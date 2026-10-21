import type { BulkTaskCommandResult } from '@shared/types/task-actions'
import { canPause } from '@shared/types/task-actions'
import { pauseTask } from './pause-task'
import type { TaskActionDeps } from './shared'

export interface BulkTaskActionFailure {
  taskId: string
  error: unknown
}

export interface BulkTaskActionResult {
  succeeded: string[]
  failed: BulkTaskActionFailure[]
}

/**
 * Fan a per-task action out over the given ids and collect the settled
 * outcomes. Shared by pauseAllTasks / resumeAllTasks and the plural IPC
 * commands (Commands.PauseTasks, …) so the bulk result semantics live in
 * one place.
 */
export async function runBulkTaskAction(
  taskIds: readonly string[],
  deps: TaskActionDeps,
  action: (taskId: string, deps: TaskActionDeps) => Promise<void>
): Promise<BulkTaskActionResult> {
  const settled = await Promise.allSettled(
    taskIds.map((taskId) => action(taskId, deps))
  )
  const result: BulkTaskActionResult = { succeeded: [], failed: [] }
  settled.forEach((outcome, index) => {
    const taskId = taskIds[index]
    if (outcome.status === 'fulfilled') {
      result.succeeded.push(taskId)
    } else {
      result.failed.push({ taskId, error: outcome.reason })
    }
  })
  // The per-task commits coalesce into the trailing window; close the bulk
  // action with one forced flush so its outcome is visible immediately
  // instead of one window later. Skipped when nothing was attempted — there
  // is no pending snapshot to force.
  if (taskIds.length > 0) deps.publishTaskUpdateNow()
  return result
}

/**
 * Map a bulk result onto the IPC-safe wire shape: Error objects do not
 * survive the boundary, so per-task failures are stringified.
 */
export function toBulkTaskCommandResult(
  result: BulkTaskActionResult
): BulkTaskCommandResult {
  return {
    succeeded: result.succeeded,
    failed: result.failed.map(({ taskId, error }) => ({
      taskId,
      reason: error instanceof Error ? error.message : String(error),
    })),
  }
}

/**
 * The download queues' part in Pause all and Resume all
 * (`createQueueBulkControl`). Without it the bulk actions ignore queues.
 */
export interface BulkQueueControl {
  /**
   * Runs `operation` while the queue scheduler is suspended: an evaluation
   * already in flight finishes first, and none starts until `operation`
   * settles, so no queue releases a task in between.
   */
  runExclusive<T>(operation: () => Promise<T>): Promise<T>
  /**
   * Stops every running queue (no completion, no post-actions) and returns
   * the members queues had released to waiting. Returns their task ids.
   */
  stopAllQueues(): ReadonlySet<string>
  /** Pauses a member its queue holds, without making it user-controlled. */
  holdTask(taskId: string): Promise<void>
  /** Restarts the queues Pause all stopped that still have work. */
  restartStoppedQueues(): void
}

export interface BulkTaskActionDeps extends TaskActionDeps {
  queueBulkControl?: BulkQueueControl
}

/** Pause all and Resume all bound to one shell's deps. */
export interface BulkTaskActions {
  pauseAll(): Promise<BulkTaskActionResult>
  resumeAll(): Promise<BulkTaskActionResult>
}

/**
 * Pause all: pauses every pausable task and stops every running download
 * queue. With queue control, the queues are stopped first, inside the
 * scheduler suspension, so none can release another task while the tasks
 * are paused; the members they had released go back to waiting, keeping
 * their positions, and are paused without becoming user-controlled.
 */
export async function pauseAllTasks(
  deps: BulkTaskActionDeps
): Promise<BulkTaskActionResult> {
  const queues = deps.queueBulkControl
  const pausable = () =>
    deps.taskManager
      .getAll()
      .filter(canPause)
      .map((task) => task.id)
  if (!queues) return runBulkTaskAction(pausable(), deps, pauseTask)
  return queues.runExclusive(() => {
    const held = queues.stopAllQueues()
    return runBulkTaskAction(pausable(), deps, (taskId, taskDeps) =>
      held.has(taskId) ? queues.holdTask(taskId) : pauseTask(taskId, taskDeps)
    )
  })
}
