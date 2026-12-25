// Copyright 2022 Woodpecker Authors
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

package pipeline

import (
	"context"
	"fmt"
	"slices"

	"github.com/rs/zerolog/log"

	"go.woodpecker-ci.org/woodpecker/v3/server"
	"go.woodpecker-ci.org/woodpecker/v3/server/forge"
	"go.woodpecker-ci.org/woodpecker/v3/server/model"
	"go.woodpecker-ci.org/woodpecker/v3/server/store"
)

// Cancel the pipeline and returns the status.
func Cancel(ctx context.Context, _forge forge.Forge, store store.Store, repo *model.Repo, user *model.User, pipeline *model.Pipeline, cancelInfo *model.CancelInfo) error {
	unlock := LockPipeline(pipeline.ID)
	defer unlock()
	// An approval may have moved the pipeline while this call waited, so decide
	// on the stored row rather than the caller's copy.
	pipeline, err := store.GetPipeline(pipeline.ID)
	if err != nil {
		return &ErrNotFound{Msg: err.Error()}
	}

	if pipeline.Status != model.StatusRunning && pipeline.Status != model.StatusPending && pipeline.Status != model.StatusBlocked {
		return &ErrBadRequest{Msg: "Cannot cancel a non-running or non-pending or non-blocked pipeline"}
	}

	workflows, err := store.WorkflowGetTree(pipeline)
	if err != nil {
		return &ErrNotFound{Msg: err.Error()}
	}

	// Mark pending steps canceled before evicting their workflows: eviction
	// signals the agents, and an agent reporting its workflow done kills every
	// step still pending. Writing them afterwards from this stale tree races
	// with that and can leave them killed.
	for _, workflow := range workflows {
		for _, step := range workflow.Children {
			switch step.State {
			case model.StatusPending:
				_, err = UpdateStepToStatusSkipped(store, *step, 0, model.StatusCanceled)
			case model.StatusBlocked:
				_, err = UpdateStepToStatusSkipped(store, *step, 0, model.StatusSkipped)
			default:
				continue
			}
			if err != nil {
				log.Error().Err(err).Msgf("cannot update workflow with id %d state", workflow.ID)
			}
		}
	}

	// Then cancel/evict the running and pending workflows from the queue
	var workflowsToCancel []string
	for _, w := range workflows {
		if w.State == model.StatusRunning || w.State == model.StatusPending {
			workflowsToCancel = append(workflowsToCancel, fmt.Sprint(w.ID))
		}
	}

	if err := server.Config.Services.Scheduler.CancelWorkflows(ctx, workflowsToCancel); err != nil {
		log.Error().Err(err).Msgf("cancel workflows: %v", workflowsToCancel)
	}

	hasPendingOnly := true

<<<<<<< 8772bccf7766c22c8fb630948fefe8b7506b68c8
	// Then update the DB status for pending workflows; running ones are set when
	// their agents stop on the cancel signal. Cancel stamps no time on any step:
	// finished steps keep their own Stopped time and the pending steps canceled
	// here never get a Started time.
=======
	// Then update the DB status for workflows that did not start
	// Running ones will be set when the agents stop on the cancel signal
	var notStarted []*model.Workflow
>>>>>>> 67ea88cdfdb1ddb651e8be51788f9890e5f5fc5d
	for _, workflow := range workflows {
		if workflow.State != model.StatusPending && workflow.State != model.StatusBlocked {
			hasPendingOnly = false
			continue
		}
		skipped, err := UpdateWorkflowToStatusSkipped(store, *workflow)
		if err != nil {
			log.Error().Err(err).Msgf("cannot update workflow with id %d state", workflow.ID)
			continue
		}
		notStarted = append(notStarted, skipped)
	}

	plState := model.StatusKilled
	if hasPendingOnly {
		plState = model.StatusCanceled
	}
	killedPipeline, err := UpdateToStatusKilled(store, *pipeline, cancelInfo, plState)
	if err != nil {
		log.Error().Err(err).Msgf("UpdateToStatusKilled: %v", pipeline)
		return err
	}

<<<<<<< 8772bccf7766c22c8fb630948fefe8b7506b68c8
	updatePipelineStatus(ctx, _forge, store, killedPipeline, repo, user)
=======
	// Only send the workflows that never started. Running ones still show
	// running in the store, their agent sends the final status itself.
	killedPipeline.Workflows = notStarted
	updatePipelineStatusOnForge(ctx, _forge, killedPipeline, repo, user)
>>>>>>> 67ea88cdfdb1ddb651e8be51788f9890e5f5fc5d

	if killedPipeline.Workflows, err = store.WorkflowGetTree(killedPipeline); err != nil {
		return err
	}

	if err := server.Config.Services.Scheduler.PublishPipelineEvent(ctx, repo, killedPipeline); err != nil {
		log.Error().Err(err).Msg("could not push pipeline status change to pubsub provider")
	}

	return nil
}

func cancelPreviousPipelines(
	ctx context.Context,
	_forge forge.Forge,
	_store store.Store,
	pipeline *model.Pipeline,
	repo *model.Repo,
	user *model.User,
) error {
	// check this event should cancel previous pipelines
	eventIncluded := slices.Contains(repo.CancelPreviousPipelineEvents, pipeline.Event)
	if !eventIncluded {
		return nil
	}

	// get all active activeBuilds
	activeBuilds, err := _store.GetActivePipelineList(repo)
	if err != nil {
		return err
	}

	for _, active := range activeBuilds {
<<<<<<< 8772bccf7766c22c8fb630948fefe8b7506b68c8
		if !supersedes(pipeline, active) {
=======
		if active.Number >= pipeline.Number {
			// Concurrent starts can see each other as active. Only cancel older pipelines.
>>>>>>> 67ea88cdfdb1ddb651e8be51788f9890e5f5fc5d
			continue
		}
		if err = Cancel(ctx, _forge, _store, repo, user, active, &model.CancelInfo{
			SupersededBy: pipeline.Number,
		}); err != nil {
			log.Error().
				Err(err).
				Str("ref", active.Ref).
				Int64("id", active.ID).
				Msg("failed to cancel pipeline")
		}
	}

	return nil
}

// supersedes reports whether pipeline should cancel active. Only an older
// pipeline is canceled, and on the same commit only by a restart or a metadata
// edit: two code pipelines created for one push would otherwise each cancel the other.
func supersedes(pipeline, active *model.Pipeline) bool {
	if active.ID == pipeline.ID || active.Event != pipeline.Event || active.Number >= pipeline.Number {
		return false
	}
	if active.Commit == pipeline.Commit && pipeline.Parent == 0 && pipeline.Event != model.EventPullMetadata {
		return false
	}
	if pipeline.Event == model.EventPush {
		return pipeline.Branch == active.Branch
	}
	return pipeline.Refspec == active.Refspec
}
