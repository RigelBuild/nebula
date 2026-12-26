// Copyright 2026 Woodpecker Authors
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

package queue

import (
	"context"
	"errors"
<<<<<<< 8772bccf7766c22c8fb630948fefe8b7506b68c8
	"strconv"
=======
	"fmt"
	"maps"
	"os"
	"slices"
	"sync"
>>>>>>> 67ea88cdfdb1ddb651e8be51788f9890e5f5fc5d
	"testing"
	"time"

	_ "github.com/mattn/go-sqlite3"
	"github.com/stretchr/testify/assert"
<<<<<<< 8772bccf7766c22c8fb630948fefe8b7506b68c8
	"github.com/stretchr/testify/mock"
=======
>>>>>>> 67ea88cdfdb1ddb651e8be51788f9890e5f5fc5d
	"github.com/stretchr/testify/require"

	"go.woodpecker-ci.org/woodpecker/v3/server/model"
	"go.woodpecker-ci.org/woodpecker/v3/server/store"
	"go.woodpecker-ci.org/woodpecker/v3/server/store/datastore"
	store_mocks "go.woodpecker-ci.org/woodpecker/v3/server/store/mocks"
	"go.woodpecker-ci.org/woodpecker/v3/server/store/types"
)

// A task that lingers in the in-memory queue but is already gone from the
// backup store must be dropped on Poll instead of being handed to the agent,
// otherwise it loops forever (re-poll, illegal-instruction, resubmit).
func TestPersistentQueuePollDropsStaleTask(t *testing.T) {
	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)

	store := store_mocks.NewMockStore(t)
	store.EXPECT().TaskSetAgent("1", int64(1)).Return(types.ErrRecordNotExist).Once()

	pq := &persistentQueue{Queue: q, store: store}

	task := genDummyTask()
	assert.NoError(t, q.PushAtOnce(ctx, []*model.Task{task}))

	got, err := pq.Poll(ctx, 1, filterFnTrue)
	assert.NoError(t, err)
	assert.Nil(t, got, "stale task must not be returned to the agent")

	info := q.Info(ctx)
	assert.Equal(t, 0, info.Stats.Pending, "stale task must be removed from pending")
	assert.Equal(t, 0, info.Stats.Running, "stale task must be removed from running")
}

func TestPersistentQueuePollDropsTaskWithMissingWorkflow(t *testing.T) {
	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)

	store := store_mocks.NewMockStore(t)
	store.EXPECT().TaskSetAgent("1", int64(1)).Return(nil).Once()
	store.EXPECT().WorkflowLoad(int64(1)).Return(nil, types.ErrRecordNotExist).Once()
	store.EXPECT().TaskDelete("1").Return(nil).Once()

	pq := &persistentQueue{Queue: q, store: store}

	task := genDummyTask()
	assert.NoError(t, q.PushAtOnce(ctx, []*model.Task{task}))

	got, err := pq.Poll(ctx, 1, filterFnTrue)
	assert.NoError(t, err)
	assert.Nil(t, got, "task without a workflow must not be returned to the agent")

	info := q.Info(ctx)
	assert.Equal(t, 0, info.Stats.Pending)
	assert.Equal(t, 0, info.Stats.Running)
}

func TestPersistentQueuePollDropsTerminalWorkflowTask(t *testing.T) {
	terminalStates := []model.StatusValue{
		model.StatusSuccess,
		model.StatusFailure,
		model.StatusKilled,
		model.StatusCanceled,
		model.StatusSkipped,
		model.StatusError,
		model.StatusDeclined,
	}

	for _, state := range terminalStates {
		t.Run(string(state), func(t *testing.T) {
			t.Parallel()
			ctx, cancel, q := setupTestQueue(t)
			defer cancel(nil)

			store := store_mocks.NewMockStore(t)
			store.EXPECT().TaskSetAgent("1", int64(1)).Return(nil).Once()
			store.EXPECT().WorkflowLoad(int64(1)).Return(&model.Workflow{ID: 1, State: state}, nil).Once()
			store.EXPECT().TaskDelete("1").Return(nil).Once()

			pq := &persistentQueue{Queue: q, store: store}

			task := genDummyTask()
			assert.NoError(t, q.PushAtOnce(ctx, []*model.Task{task}))

			got, err := pq.Poll(ctx, 1, filterFnTrue)
			assert.NoError(t, err)
			assert.Nil(t, got, "terminal workflow task must not be returned to the agent")

			info := q.Info(ctx)
			assert.Equal(t, 0, info.Stats.Pending)
			assert.Equal(t, 0, info.Stats.Running)
		})
	}
}

<<<<<<< 8772bccf7766c22c8fb630948fefe8b7506b68c8
// A task that is still present in the backup store and whose workflow is still
// active is polled normally.
func TestPersistentQueuePollReturnsLiveTask(t *testing.T) {
	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)

	store := store_mocks.NewMockStore(t)
	store.EXPECT().TaskDelete("1").Return(nil).Once()
	store.EXPECT().WorkflowLoad(int64(1)).Return(&model.Workflow{ID: 1, State: model.StatusPending}, nil).Once()

	pq := &persistentQueue{Queue: q, store: store}

	task := genDummyTask()
	assert.NoError(t, q.PushAtOnce(ctx, []*model.Task{task}))

	got, err := pq.Poll(ctx, 1, filterFnTrue)
	assert.NoError(t, err)
	assert.NotNil(t, got)
	assert.Equal(t, "1", got.ID)
}

func TestPersistentQueueRequeuePersistsBeforePoll(t *testing.T) {
	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)
	store := store_mocks.NewMockStore(t)
	task := genDummyTask()
	store.EXPECT().TaskInsertBatch([]*model.Task{task}).Return(nil).Once()
	store.EXPECT().TaskDelete("1").Return(nil).Once()
	store.EXPECT().WorkflowLoad(int64(1)).Return(&model.Workflow{ID: 1, State: model.StatusPending}, nil).Once()
	store.EXPECT().TaskInsert(mock.MatchedBy(func(snapshot *model.Task) bool {
		return snapshot.ID == task.ID && snapshot.Enqueued == task.Enqueued && snapshot.Started == 0
	})).Run(func(*model.Task) {
		assert.Equal(t, 1, q.Info(ctx).Stats.Running, "requeued task must remain reserved until its backup row is inserted")
	}).Return(nil).Once()
	store.EXPECT().TaskDelete("1").Return(nil).Once()
	store.EXPECT().WorkflowLoad(int64(1)).Return(&model.Workflow{ID: 1, State: model.StatusPending}, nil).Once()
	pq := &persistentQueue{Queue: q, store: store}

	assert.NoError(t, pq.PushAtOnce(ctx, []*model.Task{task}))
	got, err := pq.Poll(ctx, 1, filterFnTrue)
	assert.NoError(t, err)
	assert.Equal(t, task.ID, got.ID)
	assert.NoError(t, q.Reserve(ctx, got.ID, 1, false))
	assert.NoError(t, pq.Requeue(ctx, got.ID))

	got, err = pq.Poll(ctx, 2, filterFnTrue)
	assert.NoError(t, err)
	assert.Equal(t, task.ID, got.ID)
}

func TestPersistentQueueRequeuePersistsTaskSnapshot(t *testing.T) {
	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)
	store := store_mocks.NewMockStore(t)
	task := &model.Task{
		ID:           "snapshot-task",
		Data:         []byte("payload"),
		Labels:       map[string]string{"team": "queue"},
		Dependencies: []string{"upstream"},
		RunOn:        []string{"success"},
		DepStatus:    map[string]model.StatusValue{"upstream": model.StatusPending},
	}
	assert.NoError(t, q.PushAtOnce(ctx, []*model.Task{task}))
	got, err := q.Poll(ctx, 1, filterFnTrue)
	assert.NoError(t, err)
	assert.NoError(t, q.Reserve(ctx, got.ID, 1, false))

	insertStarted := make(chan struct{})
	insertContinue := make(chan struct{})
	var persistedTask *model.Task
	store.EXPECT().TaskInsert(mock.Anything).Run(func(snapshot *model.Task) {
		persistedTask = snapshot
		close(insertStarted)
		<-insertContinue
	}).Return(nil).Once()
	pq := &persistentQueue{Queue: q, store: store}

	requeueResult := make(chan error, 1)
	go func() { requeueResult <- pq.Requeue(ctx, task.ID) }()
	select {
	case <-insertStarted:
	case <-time.After(time.Second):
		t.Fatal("requeue did not start persisting the task snapshot")
	}
	q.Lock()
	q.running[got.ID].item.Data[0] = 'P'
	q.running[got.ID].item.Labels["team"] = "changed"
	q.running[got.ID].item.Dependencies[0] = "changed-upstream"
	q.running[got.ID].item.RunOn[0] = "failure"
	q.running[got.ID].item.DepStatus["upstream"] = model.StatusSuccess
	q.Unlock()
	close(insertContinue)
	select {
	case err := <-requeueResult:
		assert.NoError(t, err)
	case <-time.After(time.Second):
		t.Fatal("requeue did not complete")
	}
	assert.NotSame(t, task, persistedTask)
	assert.Equal(t, model.StatusPending, persistedTask.DepStatus["upstream"])
	assert.Equal(t, []byte("payload"), persistedTask.Data)
	assert.Equal(t, map[string]string{"team": "queue"}, persistedTask.Labels)
	assert.Equal(t, []string{"upstream"}, persistedTask.Dependencies)
	assert.Equal(t, []string{"success"}, persistedTask.RunOn)
	assert.Equal(t, map[string]model.StatusValue{"upstream": model.StatusPending}, persistedTask.DepStatus)
	assert.Equal(t, model.StatusSuccess, task.DepStatus["upstream"])
	assert.Same(t, task, q.pending.Front().Value)
}

func TestPersistentQueueRequeueInsertFailureCanRetry(t *testing.T) {
	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)
	store := store_mocks.NewMockStore(t)
	task := genDummyTask()
	assert.NoError(t, q.PushAtOnce(ctx, []*model.Task{task}))
	got, err := q.Poll(ctx, 1, filterFnTrue)
	assert.NoError(t, err)
	q.Lock()
	q.running[got.ID].deadline = time.Now().Add(-time.Second)
	q.resubmitExpiredPipelines()
	q.Unlock()
	assert.Equal(t, ExpiredTask{ID: task.ID, AgentID: 1}, receiveExpiredTask(t, q))
	assert.NoError(t, q.Reserve(ctx, got.ID, 1, true))

	store.EXPECT().TaskInsert(mock.Anything).Return(errors.New("temporary insert failure")).Once()
	store.EXPECT().TaskInsert(mock.Anything).Return(nil).Once()
	store.EXPECT().TaskDelete(task.ID).Return(nil).Once()
	store.EXPECT().WorkflowLoad(int64(1)).Return(&model.Workflow{ID: 1, State: model.StatusPending}, nil).Once()
	pq := &persistentQueue{Queue: q, store: store}
	assert.Error(t, pq.Requeue(ctx, task.ID))
	q.Lock()
	q.resubmitExpiredPipelines()
	q.Unlock()
	assert.Equal(t, ExpiredTask{ID: task.ID, AgentID: 1}, receiveExpiredTask(t, q))
	assert.NoError(t, q.Reserve(ctx, task.ID, 1, true))
	assert.NoError(t, pq.Requeue(ctx, task.ID))
	got, err = pq.Poll(ctx, 2, filterFnTrue)
	assert.NoError(t, err)
	assert.Equal(t, task.ID, got.ID)
}

func TestPersistentQueueRequeueAcceptsSurvivingBackupRow(t *testing.T) {
	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)
	store := store_mocks.NewMockStore(t)
	task := genDummyTask()
	assert.NoError(t, q.PushAtOnce(ctx, []*model.Task{task}))
	got, err := q.Poll(ctx, 1, filterFnTrue)
	assert.NoError(t, err)
	assert.NoError(t, q.Reserve(ctx, got.ID, 1, false))

	store.EXPECT().TaskInsert(mock.Anything).Return(types.ErrInsertDuplicateDetected).Once()
	store.EXPECT().TaskDelete(task.ID).Return(nil).Once()
	store.EXPECT().WorkflowLoad(int64(1)).Return(&model.Workflow{ID: 1, State: model.StatusPending}, nil).Once()
	pq := &persistentQueue{Queue: q, store: store}
	assert.NoError(t, pq.Requeue(ctx, task.ID))
	got, err = pq.Poll(ctx, 2, filterFnTrue)
	assert.NoError(t, err)
	assert.Equal(t, task.ID, got.ID)
}

func TestPersistentQueueRequeueDeletesBackupOnQueueFailure(t *testing.T) {
	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)
	store := store_mocks.NewMockStore(t)
	task := genDummyTask()
	assert.NoError(t, q.PushAtOnce(ctx, []*model.Task{task}))
	got, err := q.Poll(ctx, 1, filterFnTrue)
	assert.NoError(t, err)
	assert.NoError(t, q.Reserve(ctx, got.ID, 1, false))

	insertStarted := make(chan struct{})
	insertContinue := make(chan struct{})
	store.EXPECT().TaskInsert(mock.Anything).Run(func(*model.Task) {
		close(insertStarted)
		<-insertContinue
	}).Return(nil).Once()
	store.EXPECT().TaskDelete(task.ID).Return(nil).Once()
	pq := &persistentQueue{Queue: q, store: store}
	requeueResult := make(chan error, 1)
	go func() { requeueResult <- pq.Requeue(ctx, task.ID) }()
	select {
	case <-insertStarted:
	case <-time.After(time.Second):
		t.Fatal("requeue did not persist backup row")
	}
	assert.NoError(t, q.Done(ctx, task.ID, model.StatusSuccess))
	close(insertContinue)
	select {
	case err := <-requeueResult:
		assert.ErrorIs(t, err, ErrNotFound)
	case <-time.After(time.Second):
		t.Fatal("requeue did not observe that the task was finished")
	}
	assert.Equal(t, 0, q.Info(ctx).Stats.Running)
	assert.Equal(t, 0, q.Info(ctx).Stats.Pending)
}

=======
>>>>>>> 67ea88cdfdb1ddb651e8be51788f9890e5f5fc5d
func TestPersistentQueueDoneRemovesPendingTaskFromBackup(t *testing.T) {
	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)

	store := store_mocks.NewMockStore(t)
	store.EXPECT().TaskDelete("1").Return(nil).Once()

	pq := &persistentQueue{Queue: q, store: store}

	task := genDummyTask()
	assert.NoError(t, q.PushAtOnce(ctx, []*model.Task{task}))
	assert.NoError(t, pq.Done(ctx, task.ID, model.StatusSuccess))

	info := q.Info(ctx)
	assert.Equal(t, 0, info.Stats.Pending)
	assert.Equal(t, 0, info.Stats.Running)
}

func TestPersistentQueueDoneIgnoresAlreadyRemovedBackupTask(t *testing.T) {
	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)

	store := store_mocks.NewMockStore(t)
	store.EXPECT().TaskSetAgent("1", int64(1)).Return(nil).Once()
	store.EXPECT().WorkflowLoad(int64(1)).Return(&model.Workflow{ID: 1, State: model.StatusPending}, nil).Once()
	store.EXPECT().TaskDelete("1").Return(types.ErrRecordNotExist).Once()

	pq := &persistentQueue{Queue: q, store: store}

	task := genDummyTask()
	assert.NoError(t, q.PushAtOnce(ctx, []*model.Task{task}))

	got, err := pq.Poll(ctx, 1, filterFnTrue)
	assert.NoError(t, err)
	assert.NotNil(t, got)
	assert.NoError(t, pq.Done(ctx, task.ID, model.StatusSuccess))

	info := q.Info(ctx)
	assert.Equal(t, 0, info.Stats.Pending)
	assert.Equal(t, 0, info.Stats.Running)
}

func TestPersistentQueuePausePersistsState(t *testing.T) {
	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)

	store := store_mocks.NewMockStore(t)
	store.EXPECT().ServerConfigSet(serverConfigQueuePaused, "true").Return(nil).Once()

	pq := &persistentQueue{Queue: q, store: store}
	pq.Pause()

	assert.True(t, pq.Info(ctx).Paused)
}

func TestPersistentQueueResumePersistsState(t *testing.T) {
	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)

	store := store_mocks.NewMockStore(t)
	store.EXPECT().ServerConfigSet(serverConfigQueuePaused, "true").Return(nil).Once()
	store.EXPECT().ServerConfigSet(serverConfigQueuePaused, "false").Return(nil).Once()

	pq := &persistentQueue{Queue: q, store: store}
	pq.Pause()
	pq.Resume()

	assert.False(t, pq.Info(ctx).Paused)
}

func TestWithTaskStoreLeavesQueueRunningWhenNotPaused(t *testing.T) {
	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)

	store := store_mocks.NewMockStore(t)
	store.EXPECT().TaskList().Return(nil, nil).Once()
	store.EXPECT().ServerConfigGet(serverConfigQueuePaused).Return("false", nil).Once()

	pq := WithTaskStore(ctx, q, store)

	assert.False(t, pq.Info(ctx).Paused)
}

func TestWithTaskStoreLeavesQueueRunningWhenNoPausedConfig(t *testing.T) {
	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)

	store := store_mocks.NewMockStore(t)
	store.EXPECT().TaskList().Return(nil, nil).Once()
	store.EXPECT().ServerConfigGet(serverConfigQueuePaused).Return("", types.ErrRecordNotExist).Once()

	pq := WithTaskStore(ctx, q, store)

	assert.False(t, pq.Info(ctx).Paused)
}

// A dependency that cannot be loaded must not stop the other dependencies of
// the task from being restored.
func TestRestoreDepStatusSkipsUnloadableDependency(t *testing.T) {
	s := store_mocks.NewMockStore(t)
	s.EXPECT().WorkflowLoad(int64(1)).Return(nil, errors.New("db down")).Once()
	s.EXPECT().WorkflowLoad(int64(2)).Return(&model.Workflow{State: model.StatusFailure}, nil).Once()

	task := &model.Task{ID: "3", Dependencies: []string{"invalid", "1", "2"}}
	restoreDepStatus(s, task)

	assert.Equal(t, map[string]model.StatusValue{"2": model.StatusFailure}, task.DepStatus)
}

func setWorkflowState(t *testing.T, s store.Store, id string, state model.StatusValue) {
	t.Helper()

	var workflowID int64
	_, err := fmt.Sscan(id, &workflowID)
	require.NoError(t, err)
	workflow, err := s.WorkflowLoad(workflowID)
	require.NoError(t, err)
	workflow.State = state
	require.NoError(t, s.WorkflowUpdate(workflow))
}

// A server restart must bring the queue back as it was: queued, waiting and
// running tasks, finished dependencies (#7154) and the paused flag. Running
// tasks only get a new lease, so their agents can reconnect and go on.
func TestWithTaskStoreRestart(t *testing.T) {
	s := newTestStore(t)
	tasks := createTasks(t, s, "running", "canceled", "limited", "dependent", "done", "after-done", "failed", "after-failed", "queued")
	for _, name := range []string{"running", "limited"} {
		tasks[name].ConcurrencyGroup, tasks[name].ConcurrencyLimit = "group", 1
	}
	tasks["dependent"].Dependencies = []string{tasks["running"].ID}
	tasks["after-done"].Dependencies = []string{tasks["done"].ID}
	tasks["after-failed"].Dependencies = []string{tasks["failed"].ID}

	// first server: fill the queue, then pause and stop it
	ctx1, cancel1 := context.WithCancelCause(t.Context())
	fifo1, _ := NewMemoryQueue(ctx1, 0).(*fifo)
	q1 := WithTaskStore(ctx1, fifo1, s)
	require.False(t, q1.Info(ctx1).Paused)
	require.NoError(t, q1.PushAtOnce(ctx1, slices.Collect(maps.Values(tasks))))
	polls := map[string]int64{"running": 1, "canceled": 2, "done": 2, "failed": 2}
	var wg sync.WaitGroup
	for name, agentID := range polls {
		wg.Go(func() {
			got, err := q1.Poll(ctx1, agentID, onlyTask(tasks[name]))
			assert.NoError(t, err)
			assert.Equal(t, tasks[name], got)
		})
	}
	wg.Wait()
	for name := range polls {
		setWorkflowState(t, s, tasks[name].ID, model.StatusRunning)
	}
	setWorkflowState(t, s, tasks["done"].ID, model.StatusSuccess)
	require.NoError(t, q1.Done(ctx1, tasks["done"].ID, model.StatusSuccess))
	setWorkflowState(t, s, tasks["failed"].ID, model.StatusFailure)
	require.NoError(t, q1.Error(ctx1, tasks["failed"].ID, errors.New("workflow failed")))
	waitForProcess()
	before := q1.Info(ctx1)
	oldLease := leaseOf(fifo1, tasks["running"])
	q1.Pause()
	cancel1(nil)

	// second server: same queue, new lease
	ctx2, cancel2 := context.WithCancelCause(t.Context())
	defer cancel2(nil)
	fifo2, _ := NewMemoryQueue(ctx2, 0).(*fifo)
	q2 := WithTaskStore(ctx2, fifo2, s)
	require.True(t, q2.Info(ctx2).Paused)
	canceled := make(chan error, 1)
	go func() { canceled <- q2.Wait(ctx2, tasks["canceled"].ID) }()
	q2.Resume()
	waitForProcess()
	after := q2.Info(ctx2)
	assert.Equal(t, queueState(before), queueState(after))
	assert.True(t, leaseOf(fifo2, tasks["running"]).After(oldLease), "restored task must get a new lease")
	assert.True(t, queuedTask(after, tasks["after-done"]).ShouldRun())
	assert.False(t, queuedTask(after, tasks["after-failed"]).ShouldRun())

	// the agents of the running tasks can go on
	assert.NoError(t, q2.Extend(ctx2, 1, tasks["running"].ID))
	pollCtx, pollCancel := context.WithTimeout(ctx2, 2*processTimeInterval)
	got, _ := q2.Poll(pollCtx, 3, onlyTask(tasks["limited"]))
	pollCancel()
	assert.Nil(t, got, "restored running task must still use its concurrency slot")
	require.NoError(t, q2.ErrorAtOnce(ctx2, []string{tasks["canceled"].ID}, ErrCancel))
	select {
	case err := <-canceled:
		assert.ErrorIs(t, err, ErrCancel)
	case <-time.After(time.Second):
		t.Fatal("cancel did not reach Wait")
	}

	// finishing the running task frees its slot and its dependent
	require.NoError(t, q2.Done(ctx2, tasks["running"].ID, model.StatusSuccess))
	pollCtx, pollCancel = context.WithTimeout(ctx2, time.Second)
	got, err := q2.Poll(pollCtx, 3, onlyTask(tasks["limited"]))
	pollCancel()
	require.NoError(t, err)
	require.NotNil(t, got)
	require.Eventually(t, func() bool {
		dependent := queuedTask(q2.Info(ctx2), tasks["dependent"])
		return dependent != nil && dependent.DepStatus[tasks["running"].ID] == model.StatusSuccess
	}, time.Second, 10*time.Millisecond, "dependent must be released")

	stored, err := s.TaskList()
	require.NoError(t, err)
	var names []string
	for _, task := range stored {
		names = append(names, task.Name)
	}
	assert.ElementsMatch(t, []string{"limited", "dependent", "after-done", "after-failed", "queued"}, names)
	cancel2(nil)

	// third server: the agent of the restored task does not come back
	ctx3, cancel3 := context.WithCancelCause(t.Context())
	defer cancel3(nil)
	q3 := WithTaskStore(ctx3, NewMemoryQueue(ctx3, 200*time.Millisecond), s)
	running := q3.Info(ctx3).Running
	require.Len(t, running, 1)
	assert.Equal(t, int64(3), running[0].AgentID)
	require.Eventually(t, func() bool {
		return queuedTask(q3.Info(ctx3), tasks["limited"]) != nil
	}, 2*time.Second, 10*time.Millisecond, "expired task must be queued again")
}

// newTestStore returns a migrated in-memory SQLite store, or the database set
// by WOODPECKER_DATABASE_DRIVER and WOODPECKER_DATABASE_DATASOURCE.
func newTestStore(t *testing.T) store.Store {
	t.Helper()

	opts := &store.Opts{
		Driver: "sqlite3",
		Config: ":memory:",
		// in-memory sqlite loses its schema when the pool drops the connection
		XORM: store.XORM{MaxOpenConns: 1, MaxIdleConns: 1},
	}
	if driver := os.Getenv("WOODPECKER_DATABASE_DRIVER"); driver != "" {
		opts = &store.Opts{Driver: driver, Config: os.Getenv("WOODPECKER_DATABASE_DATASOURCE")}
	}
	s, err := datastore.NewEngine(opts)
	require.NoError(t, err)
	require.NoError(t, s.Migrate(t.Context(), true))
	t.Cleanup(func() { _ = s.Close() })

	// a shared database must not keep the queue between tests
	clearQueue := func() {
		tasks, err := s.TaskList()
		require.NoError(t, err)
		for _, task := range tasks {
			require.NoError(t, s.TaskDelete(task.ID))
		}
		_ = s.ServerConfigDelete(serverConfigQueuePaused)
	}
	clearQueue()
	t.Cleanup(clearQueue)
	return s
}

// createTasks stores a pending workflow per name and returns their queue
// tasks by name.
func createTasks(t *testing.T, s store.Store, names ...string) map[string]*model.Task {
	t.Helper()

	// a new pipeline id per call, as a shared database keeps old workflows
	pipelineID := time.Now().UnixNano()
	workflows := make([]*model.Workflow, len(names))
	for i, name := range names {
		workflows[i] = &model.Workflow{PipelineID: pipelineID, PID: i + 1, Name: name, State: model.StatusPending}
	}
	require.NoError(t, s.WorkflowsCreate(workflows))

	tasks := make(map[string]*model.Task, len(names))
	for _, workflow := range workflows {
		tasks[workflow.Name] = &model.Task{
			ID:        fmt.Sprint(workflow.ID),
			Name:      workflow.Name,
			DepStatus: make(map[string]model.StatusValue),
		}
	}
	return tasks
}

// queueState lists the tasks of each queue list in a comparable form.
func queueState(info InfoT) map[string][]string {
	state := make(map[string][]string)
	for list, tasks := range map[string][]*model.Task{"pending": info.Pending, "waiting": info.WaitingOnDeps, "running": info.Running} {
		for _, task := range tasks {
			state[list] = append(state[list], fmt.Sprintf("%s agent=%d deps=%v status=%v group=%s/%d",
				task.Name, task.AgentID, task.Dependencies, task.DepStatus, task.ConcurrencyGroup, task.ConcurrencyLimit))
		}
		slices.Sort(state[list])
	}
	return state
}

func queuedTask(info InfoT, task *model.Task) *model.Task {
	for _, queued := range append(info.Pending, info.WaitingOnDeps...) {
		if queued.ID == task.ID {
			return queued
		}
	}
	return nil
}

func leaseOf(q *fifo, task *model.Task) time.Time {
	q.Lock()
	defer q.Unlock()
	if running, ok := q.running[task.ID]; ok {
		return running.deadline
	}
	return time.Time{}
}

func onlyTask(task *model.Task) func(*model.Task) (bool, int) {
	return func(candidate *model.Task) (bool, int) { return candidate.ID == task.ID, 1 }
}

func TestPersistentQueueCancelConflictPreservesStore(t *testing.T) {
	for _, mode := range []string{"assignment before init", "reserved", "expired", "missing", "transaction failure"} {
		t.Run(mode, func(t *testing.T) {
			s := newQueueSQLiteStore(t)
			ctx, _, q := setupTestQueue(t)
			workflows := []*model.Workflow{
				{PipelineID: 1, PID: 1, Name: "pending", State: model.StatusPending},
				{PipelineID: 1, PID: 2, Name: "other", State: model.StatusPending},
			}
			require.NoError(t, s.WorkflowsCreate(workflows))
			ids := []string{strconv.FormatInt(workflows[0].ID, 10), strconv.FormatInt(workflows[1].ID, 10)}
			pq := WithTaskStore(ctx, q, s)
			require.NoError(t, pq.PushAtOnce(ctx, []*model.Task{{ID: ids[0]}, {ID: ids[1]}}))
			if mode == "assignment before init" || mode == "reserved" || mode == "expired" {
				task, err := pq.Poll(ctx, 7, func(task *model.Task) (bool, int) { return task.ID == ids[1], 1 })
				require.NoError(t, err)
				require.Equal(t, ids[1], task.ID)
				if mode == "reserved" {
					require.NoError(t, pq.Reserve(ctx, ids[1], 7, false))
				}
				if mode == "expired" {
					q.Lock()
					q.running[ids[1]].expired = true
					q.Unlock()
				}
			}
			if mode == "missing" {
				ids[1] = "999999"
			}
			beforeQueue := pq.Info(ctx)
			beforeTasks, err := s.TaskList()
			require.NoError(t, err)
			injected := errors.New("transaction failure")
			err = pq.CancelPending(ctx, ids, func() error {
				if mode == "transaction failure" {
					return injected
				}
				return s.WorkflowSupersedePending(1, []int64{workflows[0].ID, workflows[1].ID}, 2)
			})
			if mode == "transaction failure" {
				require.ErrorIs(t, err, injected)
			} else {
				require.ErrorIs(t, err, ErrPendingConflict)
			}
			assert.Equal(t, beforeQueue, pq.Info(ctx))
			afterTasks, err := s.TaskList()
			require.NoError(t, err)
			assert.Equal(t, beforeTasks, afterTasks)
			for _, wf := range workflows {
				got, err := s.WorkflowLoad(wf.ID)
				require.NoError(t, err)
				assert.Equal(t, model.StatusPending, got.State)
				assert.Nil(t, got.SupersededBy)
			}
		})
	}
}

func TestPersistentQueueCancelPendingSurvivesReload(t *testing.T) {
	s := newQueueSQLiteStore(t)
	ctx, _, q := setupTestQueue(t)
	workflows := []*model.Workflow{
		{PipelineID: 1, PID: 1, Name: "producer", State: model.StatusPending},
		{PipelineID: 1, PID: 2, Name: "consumer", State: model.StatusPending, DependsOn: []string{"producer"}},
	}
	require.NoError(t, s.WorkflowsCreate(workflows))
	ids := []string{strconv.FormatInt(workflows[0].ID, 10), strconv.FormatInt(workflows[1].ID, 10)}
	pq := WithTaskStore(ctx, q, s)
	require.NoError(t, pq.PushAtOnce(ctx, []*model.Task{{ID: ids[0]}, {ID: ids[1], Dependencies: []string{ids[0]}}}))
	require.NoError(t, pq.CancelPending(ctx, ids, func() error {
		return s.WorkflowSupersedePending(1, []int64{workflows[0].ID, workflows[1].ID}, 2)
	}))
	stored, err := s.TaskList()
	require.NoError(t, err)
	assert.Empty(t, stored)
	ctx2, _, q2 := setupTestQueue(t)
	reloaded := WithTaskStore(ctx2, q2, s)
	for _, candidate := range []Queue{pq, reloaded} {
		pollCtx, cancel := context.WithTimeout(ctx, 250*time.Millisecond)
		task, err := candidate.Poll(pollCtx, 1, filterFnTrue)
		cancel()
		assert.Nil(t, task)
		assert.Error(t, err)
	}
}

func TestPersistentQueueEnqueueAndReloadTimes(t *testing.T) {
	s := newQueueSQLiteStore(t)
	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)

	task := &model.Task{ID: "queued-at"}
	pq := WithTaskStore(ctx, q, s)
	require.NoError(t, pq.PushAtOnce(ctx, []*model.Task{task}))

	stored, err := s.TaskList()
	require.NoError(t, err)
	require.Len(t, stored, 1)
	assert.NotZero(t, stored[0].Enqueued)
	enqueued := stored[0].Enqueued

	ctx2, cancel2, q2 := setupTestQueue(t)
	defer cancel2(nil)
	reloaded := WithTaskStore(ctx2, q2, s)
	reloadedTask := findQueuedTask(t, reloaded.Info(ctx2), task.ID)
	assert.Equal(t, enqueued, reloadedTask.Enqueued)
	assert.Zero(t, reloadedTask.Started)

	stored, err = s.TaskList()
	require.NoError(t, err)
	require.Len(t, stored, 1)
	assert.Equal(t, enqueued, stored[0].Enqueued)
}

func TestPersistentQueueLegacyTaskKeepsUnknownEnqueueTimeAfterReload(t *testing.T) {
	s := newQueueSQLiteStore(t)
	legacy := &model.Task{ID: "legacy-zero"}
	require.NoError(t, s.TaskInsert(legacy))

	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)
	reloaded := WithTaskStore(ctx, q, s)
	assert.Zero(t, findQueuedTask(t, reloaded.Info(ctx), legacy.ID).Enqueued)

	stored, err := s.TaskList()
	require.NoError(t, err)
	require.Len(t, stored, 1)
	assert.Zero(t, stored[0].Enqueued)

	ctx2, cancel2, q2 := setupTestQueue(t)
	defer cancel2(nil)
	reloadedAgain := WithTaskStore(ctx2, q2, s)
	assert.Zero(t, findQueuedTask(t, reloadedAgain.Info(ctx2), legacy.ID).Enqueued)
}

func TestPersistentQueueRequeueClearsStartedInInfoAndStore(t *testing.T) {
	s := newQueueSQLiteStore(t)
	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)

	task := &model.Task{ID: "requeued-times", Enqueued: 123}
	pq := WithTaskStore(ctx, q, s)
	require.NoError(t, pq.PushAtOnce(ctx, []*model.Task{task}))

	got, err := pq.Poll(ctx, 1, filterFnTrue)
	require.NoError(t, err)
	require.NotNil(t, got)
	assert.NotZero(t, got.Started)

	require.NoError(t, q.Reserve(ctx, got.ID, 1, false))
	require.NoError(t, pq.Requeue(ctx, got.ID))
	assert.Zero(t, findQueuedTask(t, pq.Info(ctx), task.ID).Started)

	stored, err := s.TaskList()
	require.NoError(t, err)
	require.Len(t, stored, 1)
	assert.Zero(t, stored[0].Started)
	assert.Equal(t, int64(123), stored[0].Enqueued)
}

func TestPersistentQueueExpiryRequeueClearsStartedInInfoAndStore(t *testing.T) {
	s := newQueueSQLiteStore(t)
	ctx, cancel, q := setupTestQueue(t)
	defer cancel(nil)

	task := &model.Task{ID: "expired-times", Enqueued: 123}
	pq := WithTaskStore(ctx, q, s)
	require.NoError(t, pq.PushAtOnce(ctx, []*model.Task{task}))

	got, err := pq.Poll(ctx, 1, filterFnTrue)
	require.NoError(t, err)
	require.NotNil(t, got)
	assert.NotZero(t, got.Started)

	q.Lock()
	q.running[got.ID].deadline = time.Now().Add(-time.Second)
	q.resubmitExpiredPipelines()
	q.Unlock()

	event := receiveExpiredTask(t, q)
	require.NoError(t, pq.Reserve(ctx, event.ID, event.AgentID, true))
	require.NoError(t, pq.Requeue(ctx, event.ID))
	assert.Zero(t, findQueuedTask(t, pq.Info(ctx), task.ID).Started)

	stored, err := s.TaskList()
	require.NoError(t, err)
	require.Len(t, stored, 1)
	assert.Zero(t, stored[0].Started)
	assert.Equal(t, int64(123), stored[0].Enqueued)
}

// setupRestartedDependency polls the dependency so its row is deleted, then
// restarts the queue over the same store and returns it with both task IDs.
func setupRestartedDependency(t *testing.T) (context.Context, Queue, string, string) {
	t.Helper()
	s := newQueueSQLiteStore(t)
	ctx, _, q := setupTestQueue(t)
	workflows := []*model.Workflow{
		{PipelineID: 1, PID: 1, Name: "dep", State: model.StatusPending},
		{PipelineID: 1, PID: 2, Name: "consumer", State: model.StatusPending, DependsOn: []string{"dep"}},
	}
	require.NoError(t, s.WorkflowsCreate(workflows))
	depID := strconv.FormatInt(workflows[0].ID, 10)
	consumerID := strconv.FormatInt(workflows[1].ID, 10)

	pq := WithTaskStore(ctx, q, s)
	require.NoError(t, pq.PushAtOnce(ctx, []*model.Task{
		{ID: depID, DepStatus: map[string]model.StatusValue{}},
		{ID: consumerID, Dependencies: []string{depID}, DepStatus: map[string]model.StatusValue{}},
	}))
	dep, err := pq.Poll(ctx, 1, func(task *model.Task) (bool, int) { return task.ID == depID, 1 })
	require.NoError(t, err)
	require.NotNil(t, dep)
	require.Equal(t, depID, dep.ID)

	ctx2, _, q2 := setupTestQueue(t)
	return ctx2, WithTaskStore(ctx2, q2, s), depID, consumerID
}

// After a restart the dependency is no longer in the queue. Its Done must
// still release the dependent with the dependency's status.
func TestWithTaskStoreRestartReleasesDependentOnUnknownDone(t *testing.T) {
	ctx, restarted, depID, consumerID := setupRestartedDependency(t)

	require.ErrorIs(t, restarted.Done(ctx, depID, model.StatusSuccess), ErrNotFound)

	pollCtx, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	consumer, err := restarted.Poll(pollCtx, 1, func(task *model.Task) (bool, int) { return task.ID == consumerID, 1 })
	require.NoError(t, err)
	require.NotNil(t, consumer)
	assert.Equal(t, model.StatusSuccess, consumer.DepStatus[depID])
}

func newQueueSQLiteStore(t *testing.T) store.Store {
	t.Helper()
	s, err := datastore.NewEngine(&store.Opts{
		Driver: "sqlite3",
		Config: ":memory:",
		XORM:   store.XORM{MaxOpenConns: 1, MaxIdleConns: 1},
	})
	require.NoError(t, err)
	require.NoError(t, s.Migrate(t.Context(), true))
	t.Cleanup(func() {
		require.NoError(t, s.Close())
	})
	return s
}

func findQueuedTask(t *testing.T, info InfoT, id string) *model.Task {
	t.Helper()
	for _, tasks := range [][]*model.Task{info.Pending, info.WaitingOnDeps} {
		for _, task := range tasks {
			if task.ID == id {
				return task
			}
		}
	}
	require.FailNowf(t, "task not queued", "task %s not in %s", id, info.String())
	return nil
}
