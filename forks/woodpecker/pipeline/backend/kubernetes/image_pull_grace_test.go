// Copyright 2026 Woodpecker Authors
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//      http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

package kubernetes

import (
	"context"
	"errors"
	"io"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	kube_core_v1 "k8s.io/api/core/v1"
	kube_meta_v1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	kube_runtime "k8s.io/apimachinery/pkg/runtime"
	"k8s.io/client-go/kubernetes/fake"
	kube_testing "k8s.io/client-go/testing"

	"go.woodpecker-ci.org/woodpecker/v3/pipeline/backend/types"
	"go.woodpecker-ci.org/woodpecker/v3/pipeline/logging"
	"go.woodpecker-ci.org/woodpecker/v3/pipeline/runtime"
	"go.woodpecker-ci.org/woodpecker/v3/pipeline/state"
	"go.woodpecker-ci.org/woodpecker/v3/pipeline/tracing"
)

const (
	pullTestImage   = "registry.example/app:v1"
	pullTestMessage = "registry answered 503"
)

type pullTest struct {
	client   *fake.Clientset
	engine   *kube
	step     *types.Step
	podName  string
	watching <-chan struct{}
}

type pullResult struct {
	state *types.State
	err   error
}

// newPullTest stores a Pending step pod whose container waits for the given reason.
func newPullTest(t *testing.T, window time.Duration, reason string) *pullTest {
	t.Helper()
	client := fake.NewClientset()
	engine := makeEngine(client)
	engine.imagePullGraceWindow = window
	step := makeStep("pull-grace")
	podName, err := stepToPodName(step)
	require.NoError(t, err)
	p := &pullTest{client: client, engine: engine, step: step, podName: podName}
	_, err = client.CoreV1().Pods("test-ns").Create(t.Context(), p.waitingPod(reason), kube_meta_v1.CreateOptions{})
	require.NoError(t, err)
	p.watching = watchPods(client)
	return p
}

func (p *pullTest) pod(phase kube_core_v1.PodPhase, state kube_core_v1.ContainerState) *kube_core_v1.Pod {
	pod := recreateTestPod(p.podName, phase, state)
	pod.Spec.Containers[0].Image = pullTestImage
	return pod
}

func (p *pullTest) waitingPod(reason string) *kube_core_v1.Pod {
	return p.pod(kube_core_v1.PodPending, kube_core_v1.ContainerState{
		Waiting: &kube_core_v1.ContainerStateWaiting{Reason: reason, Message: pullTestMessage},
	})
}

func (p *pullTest) update(t *testing.T, pod *kube_core_v1.Pod) {
	t.Helper()
	_, err := p.client.CoreV1().Pods("test-ns").Update(t.Context(), pod, kube_meta_v1.UpdateOptions{})
	require.NoError(t, err)
}

// waitStep starts WaitStep and returns once its informer is watching.
func (p *pullTest) waitStep(ctx context.Context, t *testing.T) <-chan pullResult {
	t.Helper()
	done := make(chan pullResult, 1)
	go func() {
		state, err := p.engine.WaitStep(ctx, p.step, "task-pull")
		done <- pullResult{state, err}
	}()
	awaitNextRegistration(t, p.watching, "WaitStep's watch")
	return done
}

// waitUp starts waitPodUp and returns once its informer is watching.
func (p *pullTest) waitUp(ctx context.Context, t *testing.T) <-chan pullResult {
	t.Helper()
	done := make(chan pullResult, 1)
	go func() {
		_, err := p.engine.waitPodUp(ctx, p.step, p.podName)
		done <- pullResult{err: err}
	}()
	awaitNextRegistration(t, p.watching, "waitPodUp's watch")
	return done
}

func awaitPullResult(t *testing.T, done <-chan pullResult) pullResult {
	t.Helper()
	select {
	case res := <-done:
		return res
	case <-time.After(5 * time.Second):
		t.Fatal("wait did not return")
		return pullResult{}
	}
}

func assertStillWaiting(t *testing.T, done <-chan pullResult, hold time.Duration) {
	t.Helper()
	select {
	case res := <-done:
		t.Fatalf("wait returned early: state=%v err=%v", res.state, res.err)
	case <-time.After(hold):
	}
}

func assertPullError(t *testing.T, res pullResult) {
	t.Helper()
	require.Error(t, res.err)
	assert.Nil(t, res.state)
	assert.ErrorContains(t, res.err, pullTestImage)
	assert.ErrorContains(t, res.err, pullTestMessage)
}

func TestWaitStepSucceedsWhenPullRecoversWithinWindow(t *testing.T) {
	const window = 500 * time.Millisecond
	p := newPullTest(t, window, "ErrImagePull")
	done := p.waitStep(t.Context(), t)

	// The pull fails a second time before the third attempt gets the image.
	for _, reason := range []string{"ImagePullBackOff", "ErrImagePull", "ImagePullBackOff"} {
		p.update(t, p.waitingPod(reason))
	}
	p.update(t, p.pod(kube_core_v1.PodRunning, runningState()))
	// The step outlives the window, so a timer left armed would end the wait.
	assertStillWaiting(t, done, 2*window)
	p.update(t, p.pod(kube_core_v1.PodSucceeded, exitedState(0)))

	res := awaitPullResult(t, done)
	require.NoError(t, res.err)
	require.NotNil(t, res.state)
	assert.True(t, res.state.Exited)
	assert.Equal(t, 0, res.state.ExitCode)
}

// The informer still shows the failed pull when the window closes, but the Get sees it recovered.
func TestWaitStepKeepsWaitingWhenPullRecoversAsWindowCloses(t *testing.T) {
	p := newPullTest(t, 100*time.Millisecond, "ImagePullBackOff")
	var gets atomic.Int32
	rechecked := make(chan struct{})
	p.client.PrependReactor("get", "pods", func(kube_testing.Action) (bool, kube_runtime.Object, error) {
		// The first Get is WaitStep's initial one; the second is the recheck.
		if gets.Add(1) != 2 {
			return false, nil, nil
		}
		close(rechecked)
		return true, p.pod(kube_core_v1.PodRunning, runningState()), nil
	})
	done := p.waitStep(t.Context(), t)

	awaitGate(t, rechecked, "recheck after the window")
	assertStillWaiting(t, done, 200*time.Millisecond)
	p.update(t, p.pod(kube_core_v1.PodSucceeded, exitedState(3)))

	res := awaitPullResult(t, done)
	require.NoError(t, res.err)
	require.NotNil(t, res.state)
	assert.Equal(t, 3, res.state.ExitCode)
}

func TestWaitStepFailsWhenPullNeverRecovers(t *testing.T) {
	p := newPullTest(t, 100*time.Millisecond, "ImagePullBackOff")
	assertPullError(t, awaitPullResult(t, p.waitStep(t.Context(), t)))
}

func TestWaitStepPullWindowIsNotExtendedByReasonChanges(t *testing.T) {
	p := newPullTest(t, time.Second, "ImagePullBackOff")
	done := p.waitStep(t.Context(), t)

	reasons := []string{"ErrImagePull", "ImagePullBackOff", "ContainerCreating", "ImagePullBackOff"}
	// Each change arrives well inside the window, so a restarted timer would never fire.
	ticker := time.NewTicker(50 * time.Millisecond)
	defer ticker.Stop()
	deadline := time.After(3 * time.Second)
	for i := 0; ; i++ {
		select {
		case res := <-done:
			assert.Nil(t, res.state)
			assert.ErrorContains(t, res.err, pullTestImage)
			return
		case <-deadline:
			t.Fatal("reason changes extended the pull window")
		case <-ticker.C:
			p.update(t, p.waitingPod(reasons[i%len(reasons)]))
		}
	}
}

// countLogOpens fails every log request as the kubelet does for a container that never started.
func countLogOpens(engine *kube) *atomic.Int32 {
	var opens atomic.Int32
	engine.openLogStream = func(context.Context, string, string, *kube_core_v1.PodLogOptions) (io.ReadCloser, error) {
		opens.Add(1)
		return nil, errors.New(`container is waiting to start: trying and failing to pull image (400 Bad Request)`)
	}
	return &opens
}

// These waits can return before their informer watches, so they are called directly.
func TestInvalidImageNameFailsAtOnce(t *testing.T) {
	p := newPullTest(t, time.Hour, "InvalidImageName")
	opens := countLogOpens(p.engine)
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()

	state, err := p.engine.WaitStep(ctx, p.step, "task-pull")
	assertPullError(t, pullResult{state, err})

	logs, err := p.engine.TailStep(ctx, p.step, "task-pull")
	assert.Nil(t, logs)
	assertPullError(t, pullResult{err: err})
	assert.Zero(t, opens.Load(), "a pod without its image has no log to open")
}

// TailStep runs before WaitStep, so a step that never pulls fails to start with the pull error.
func TestRuntimeReportsImagePullThatNeverRecovers(t *testing.T) {
	engine, client := makeResourceTestEngine()
	engine.imagePullGraceWindow = 100 * time.Millisecond
	opens := countLogOpens(engine)
	client.PrependReactor("create", "pods", func(action kube_testing.Action) (bool, kube_runtime.Object, error) {
		create, ok := action.(kube_testing.CreateAction)
		if !ok {
			return false, nil, nil
		}
		pod, ok := create.GetObject().(*kube_core_v1.Pod)
		if !ok {
			return false, nil, nil
		}
		pod = pod.DeepCopy()
		pod.Status.Phase = kube_core_v1.PodPending
		pod.Status.ContainerStatuses = []kube_core_v1.ContainerStatus{{
			Name: pod.Spec.Containers[0].Name,
			State: kube_core_v1.ContainerState{
				Waiting: &kube_core_v1.ContainerStateWaiting{Reason: "ImagePullBackOff", Message: pullTestMessage},
			},
		}}
		return true, pod, client.Tracker().Create(action.GetResource(), pod, action.GetNamespace())
	})

	step := makeStep("pull-runtime")
	step.Type = types.StepTypeCommands
	step.Image = pullTestImage
	step.Commands = []string{"true"}
	step.Environment = map[string]string{}
	step.OnSuccess = true

	var final atomic.Pointer[types.State]
	workflow := runtime.New(makeResourceTestWorkflow("task-pull", step), engine,
		runtime.WithTaskUUID("task-pull"),
		runtime.WithTracer(tracing.TraceFunc(func(s *state.State) error {
			if s.CurrStepState.Exited {
				final.Store(&s.CurrStepState)
			}
			return nil
		})),
		runtime.WithLogger(logging.Logger(func(*types.Step, io.ReadCloser) error { return nil })),
	)

	done := make(chan error, 1)
	go func() { done <- workflow.Run(t.Context()) }()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("the step did not fail when the pull window closed")
	}

	got := final.Load()
	require.NotNil(t, got)
	assert.Equal(t, 1, got.ExitCode)
	require.Error(t, got.Error)
	assert.ErrorContains(t, got.Error, pullTestImage)
	assert.ErrorContains(t, got.Error, pullTestMessage)
	assert.Zero(t, opens.Load(), "the log retry would add a minute and hide the pull error")
}

func TestImagePullErrorReasons(t *testing.T) {
	p := &pullTest{podName: "pull-reasons"}
	for _, reason := range []string{"ErrImagePull", "ImagePullBackOff", "InvalidImageName", "RegistryUnavailable", "SignatureValidationFailed"} {
		assert.ErrorContains(t, imagePullError(p.waitingPod(reason), false), reason)
	}
	assert.NoError(t, imagePullError(p.waitingPod("ContainerCreating"), false))
	assert.ErrorContains(t, imagePullError(p.waitingPod("ContainerCreating"), true), pullTestImage)
}

func TestWaitStepCancelDuringPullWindow(t *testing.T) {
	p := newPullTest(t, time.Hour, "ImagePullBackOff")
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	done := p.waitStep(ctx, t)
	assertStillWaiting(t, done, 100*time.Millisecond)

	cancel()

	require.ErrorIs(t, awaitPullResult(t, done).err, context.Canceled)
}

func TestWaitPodUpSurvivesRecoveredPull(t *testing.T) {
	p := newPullTest(t, time.Hour, "ImagePullBackOff")
	done := p.waitUp(t.Context(), t)
	assertStillWaiting(t, done, 200*time.Millisecond)

	p.update(t, p.pod(kube_core_v1.PodRunning, runningState()))

	require.NoError(t, awaitPullResult(t, done).err)
}

func TestWaitPodUpFailsAfterPullWindow(t *testing.T) {
	p := newPullTest(t, 100*time.Millisecond, "ImagePullBackOff")
	assertPullError(t, awaitPullResult(t, p.waitUp(t.Context(), t)))
}
