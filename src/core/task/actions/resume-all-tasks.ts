import { canResume } from '@shared/types/task-actions'
import { type BulkTaskActionResult, runBulkTaskAction } from './pause-all-tasks'
import { resumeTask } from './resume-task'
import type { TaskActionDeps } from './shared'

/** Resumes every paused task except those a download queue is holding. */
export async function resumeAllTasks(
  deps: TaskActionDeps
): Promise<BulkTaskActionResult> {
  return runBulkTaskAction(
    deps.taskManager
      .getAll()
      .filter((task) => canResume(task) && deps.isQueueHeld?.(task.id) !== true)
      .map((task) => task.id),
    deps,
    resumeTask
  )
}
