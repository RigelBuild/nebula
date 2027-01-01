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
	"fmt"
	"sync"
	"time"

	kube_core_v1 "k8s.io/api/core/v1"
)

// defaultImagePullGrace is how long a failed image pull has to recover, as Kubernetes retries it.
const defaultImagePullGrace = 3 * time.Minute

// imagePullGrace is the pull recovery window of one wait. The first ImagePullBackOff it observes
// arms the only timer it will ever have, so no later observation can extend the window.
type imagePullGrace struct {
	window time.Duration
	// expired is closed when the window ends without the containers having started.
	expired chan struct{}

	mu      sync.Mutex
	timer   *time.Timer
	stopped bool
}

func (e *kube) newImagePullGrace() *imagePullGrace {
	window := e.imagePullGraceWindow
	if window == 0 {
		window = defaultImagePullGrace
	}
	return &imagePullGrace{window: window, expired: make(chan struct{})}
}

// observe arms the window on the first ImagePullBackOff and disarms it once the containers start.
func (g *imagePullGrace) observe(pod *kube_core_v1.Pod) {
	g.mu.Lock()
	defer g.mu.Unlock()
	switch {
	case g.stopped:
	case g.timer == nil:
		if isImagePullBackOffState(pod) {
			g.timer = time.AfterFunc(g.window, func() { close(g.expired) })
		}
	case containersStarted(pod):
		g.timer.Stop()
	}
}

// stop ends the wait's window. Informer handlers can still run afterwards, so it also bars arming.
func (g *imagePullGrace) stop() {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.stopped = true
	if g.timer != nil {
		g.timer.Stop()
	}
}

func containersStarted(pod *kube_core_v1.Pod) bool {
	for _, status := range pod.Status.ContainerStatuses {
		if status.State.Running == nil && status.State.Terminated == nil {
			return false
		}
	}
	return len(pod.Status.ContainerStatuses) > 0
}

// imagePullError reports a container still waiting on its image. Once the window has closed,
// ContainerCreating counts too: it is a retry that has not pulled the image yet.
func imagePullError(pod *kube_core_v1.Pod, windowClosed bool) error {
	for _, status := range pod.Status.ContainerStatuses {
		waiting := status.State.Waiting
		if waiting == nil {
			continue
		}
		switch waiting.Reason {
		case "ErrImagePull", "ImagePullBackOff", "InvalidImageName", "RegistryUnavailable", "SignatureValidationFailed":
		case "ContainerCreating":
			if !windowClosed {
				continue
			}
		default:
			continue
		}
		var image string
		for _, container := range pod.Spec.Containers {
			if container.Name == status.Name {
				image = container.Image
				break
			}
		}
		return fmt.Errorf("could not pull image %q for pod %s: %s: %s", image, pod.Name, waiting.Reason, waiting.Message)
	}
	return nil
}
