import { canResume } from '@shared/types/task-actions'
import {
  type BulkTaskActionDeps,
  type BulkTaskActionResult,
  runBulkTaskAction,
} from './pause-all-tasks'
import { resumeTask } from './resume-task'

/**
 * Resume all: resumes every paused task except those a download queue is
 * holding. With queue control it first restarts the queues Pause all
 * stopped; they then release their held members in order.
 */
export async function resumeAllTasks(
  deps: BulkTaskActionDeps
): Promise<BulkTaskActionResult> {
  const resumeTasks = () =>
    runBulkTaskAction(
      deps.taskManager
        .getAll()
        .filter(
          (task) => canResume(task) && deps.isQueueHeld?.(task.id) !== true
        )
        .map((task) => task.id),
      deps,
      resumeTask
    )
  const queues = deps.queueBulkControl
  if (!queues) return resumeTasks()
  return queues.runExclusive(() => {
    queues.restartStoppedQueues()
    return resumeTasks()
  })
}
