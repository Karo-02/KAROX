import { minCap } from '@core/speed-limit/effective-limits'
import type {
  DownloadQueueConfig,
  QueueEntry,
  QueueRuntime,
} from '@shared/schemas/download-queue'
import {
  type DownloadTask,
  TaskInstancePhase,
  TaskKind,
  TaskStatus,
} from '@shared/types/task'
import { dueOccurrence } from './queue-schedule-clock'

/**
 * Pure planning for download queues. The scheduler feeds it a snapshot of
 * queues, entries, and tasks, then applies the returned actions.
 *
 * Per-queue concurrency is enforced above the engine: a task the queue holds
 * (`waiting`) sits paused in the engine, and the planner releases waiting
 * tasks in position order while the queue has free slots. Active
 * user-controlled (`manual`) members count toward the slots but are never
 * paused by the queue.
 *
 * v1 limitation: media tasks (HLS/mux, coordinator-owned with no single
 * engine handle) and magnets still resolving metadata are queue members and
 * count as active, but the planner never holds or releases them.
 */

/** The smallest per-task share of a queue-wide speed limit, bytes/s. */
export const MIN_QUEUE_TASK_SPEED_LIMIT = 1024

export interface PlannerQueue {
  id: string
  config: DownloadQueueConfig
  runtime: QueueRuntime
}

export interface AppliedSpeedLimit {
  gid: string
  bytes: number
}

export interface QueuePlanInput {
  queues: readonly PlannerQueue[]
  entries: readonly QueueEntry[]
  tasks: ReadonlyMap<string, DownloadTask>
  /** Tasks the scheduler started whose new status has not been observed. */
  pendingStarts: ReadonlySet<string>
  /** Tasks the scheduler must not start this tick (recent start failure). */
  deferredStarts?: ReadonlySet<string>
  /** Tasks the scheduler started or retried during each queue's current run. */
  participants: ReadonlyMap<string, ReadonlySet<string>>
  /** Speed limits the scheduler has applied, by task id. */
  appliedLimits: ReadonlyMap<string, AppliedSpeedLimit>
  now: number
}

export type QueueAction =
  | { type: 'queueStarted'; queueId: string; by: 'schedule'; key: string }
  | { type: 'queueStopped'; queueId: string }
  | { type: 'queueCompleted'; queueId: string; taskIds: string[] }
  | { type: 'start'; queueId: string; taskId: string }
  | { type: 'retry'; queueId: string; taskId: string }
  /** Return a released member to `waiting`; `pauseEngine` when it is live. */
  | { type: 'hold'; queueId: string; taskId: string; pauseEngine: boolean }
  | { type: 'setLimit'; taskId: string; gid: string; bytes: number }
  /** Restore the task's own download cap (`bytes`, 0 = unlimited). */
  | { type: 'clearLimit'; taskId: string; gid: string; bytes: number }

const ACTIVE_STATUSES: ReadonlySet<TaskStatus> = new Set([
  TaskStatus.Downloading,
  TaskStatus.FetchingMetadata,
  TaskStatus.MetadataReady,
  TaskStatus.Queued,
  TaskStatus.Finalizing,
])

export function isActiveTask(task: DownloadTask): boolean {
  return ACTIVE_STATUSES.has(task.status)
}

function isMagnetMetadataPhase(task: DownloadTask): boolean {
  return (
    task.status === TaskStatus.FetchingMetadata ||
    task.status === TaskStatus.MetadataReady ||
    task.instances.some(
      (instance) =>
        instance.phase === TaskInstancePhase.MagnetMetadataResolution
    )
  )
}

/** Whether a queue may hold (pause) and later release this task. */
export function canBeQueueHeld(task: DownloadTask): boolean {
  return (
    (task.kind === TaskKind.Direct || task.kind === TaskKind.Bt) &&
    task.engineTaskId !== '' &&
    !isMagnetMetadataPhase(task)
  )
}

const FINISHED_STATUSES: ReadonlySet<TaskStatus> = new Set([
  TaskStatus.Completed,
  TaskStatus.Seeding,
  TaskStatus.Removed,
  TaskStatus.Error,
])

/** Finished for a queue run; a task that no longer exists is finished. */
function isFinished(task: DownloadTask | undefined): boolean {
  return task === undefined || FINISHED_STATUSES.has(task.status)
}

function isActiveMember(
  task: DownloadTask,
  pendingStarts: ReadonlySet<string>
): boolean {
  return pendingStarts.has(task.id) || isActiveTask(task)
}

function canRetry(
  entry: QueueEntry,
  task: DownloadTask,
  config: DownloadQueueConfig
): boolean {
  return (
    entry.state !== 'manual' &&
    task.status === TaskStatus.Error &&
    entry.attempts < config.retries
  )
}

function canRelease(entry: QueueEntry, task: DownloadTask): boolean {
  return (
    entry.state === 'waiting' &&
    task.status === TaskStatus.Paused &&
    canBeQueueHeld(task)
  )
}

/**
 * Whether a running queue still has anything to do: a queue-controlled
 * member that is active, a held member it can release, or a failure it can
 * retry. User-controlled members never keep a run open.
 */
export function queueHasOpenWork(
  config: DownloadQueueConfig,
  members: readonly QueueEntry[],
  tasks: ReadonlyMap<string, DownloadTask>
): boolean {
  return members.some((entry) => {
    const task = tasks.get(entry.taskId)
    if (!task || entry.state === 'manual') return false
    return (
      isActiveTask(task) ||
      canRelease(entry, task) ||
      canRetry(entry, task, config)
    )
  })
}

/**
 * Whether starting a stopped queue would give it anything to do: a member
 * the start would hold and the queue can release (paused), or a failure it
 * can retry. Mirrors what `DownloadQueueService.startQueue` holds.
 */
export function queueHasStartableWork(
  config: DownloadQueueConfig,
  members: readonly QueueEntry[],
  tasks: ReadonlyMap<string, DownloadTask>
): boolean {
  return members.some((entry) => {
    const task = tasks.get(entry.taskId)
    if (!task || !canBeQueueHeld(task) || isActiveTask(task)) return false
    return (
      task.status === TaskStatus.Paused ||
      (task.status === TaskStatus.Error && config.retries > 0)
    )
  })
}

/** Plans one tick. Queues that change running state are planned again on
 *  the next tick, after the scheduler persisted the transition. */
export function planQueueTick(input: QueuePlanInput): QueueAction[] {
  const actions: QueueAction[] = []
  const entriesByQueue = new Map<string, QueueEntry[]>()
  for (const entry of input.entries) {
    const list = entriesByQueue.get(entry.queueId) ?? []
    list.push(entry)
    entriesByQueue.set(entry.queueId, list)
  }
  const limited = new Map<string, number>()

  for (const queue of input.queues) {
    const members = [...(entriesByQueue.get(queue.id) ?? [])].sort(
      (a, b) => a.position - b.position || a.taskId.localeCompare(b.taskId)
    )
    const transition = planTransition(queue, input.now)
    if (transition) {
      actions.push(transition)
      continue
    }
    if (!queue.runtime.running) {
      planStopped(queue, members, input, actions)
      continue
    }
    planRunning(queue, members, input, actions, limited)
  }

  planLimits(input, limited, actions)
  return actions
}

function planTransition(queue: PlannerQueue, now: number): QueueAction | null {
  const { runtime, config } = queue
  if (
    runtime.running &&
    runtime.scheduledStopAt !== null &&
    now >= runtime.scheduledStopAt
  ) {
    return { type: 'queueStopped', queueId: queue.id }
  }
  const due = dueOccurrence(config.schedule, runtime, now)
  if (due) {
    return {
      type: 'queueStarted',
      queueId: queue.id,
      by: 'schedule',
      key: due.key,
    }
  }
  return null
}

/** A stopped queue keeps nothing it released running. */
function planStopped(
  queue: PlannerQueue,
  members: readonly QueueEntry[],
  input: QueuePlanInput,
  actions: QueueAction[]
): void {
  for (const entry of members) {
    if (entry.state !== 'released') continue
    const task = input.tasks.get(entry.taskId)
    if (!task || !canBeQueueHeld(task)) continue
    if (isActiveMember(task, input.pendingStarts)) {
      actions.push({
        type: 'hold',
        queueId: queue.id,
        taskId: task.id,
        pauseEngine: true,
      })
    } else if (task.status === TaskStatus.Paused) {
      actions.push({
        type: 'hold',
        queueId: queue.id,
        taskId: task.id,
        pauseEngine: false,
      })
    }
  }
}

function planRunning(
  queue: PlannerQueue,
  members: readonly QueueEntry[],
  input: QueuePlanInput,
  actions: QueueAction[],
  limited: Map<string, number>
): void {
  const { config } = queue
  let active = 0
  const engineMembers: DownloadTask[] = []
  for (const entry of members) {
    const task = input.tasks.get(entry.taskId)
    if (!task || !isActiveMember(task, input.pendingStarts)) continue
    active++
    if (task.engineTaskId) engineMembers.push(task)
  }

  let slots = config.maxConcurrent - active
  let pendingWork = false
  let activeReleased = false
  for (const entry of members) {
    const task = input.tasks.get(entry.taskId)
    if (!task) continue
    if (isActiveMember(task, input.pendingStarts)) {
      if (entry.state !== 'manual') activeReleased = true
      continue
    }
    const retry = canRetry(entry, task, config)
    const release = canRelease(entry, task)
    if (!retry && !release) continue
    pendingWork = true
    if (slots <= 0 || input.deferredStarts?.has(task.id)) continue
    slots--
    actions.push({
      type: retry ? 'retry' : 'start',
      queueId: queue.id,
      taskId: task.id,
    })
  }

  if (config.speedLimit > 0 && engineMembers.length > 0) {
    const share = Math.max(
      MIN_QUEUE_TASK_SPEED_LIMIT,
      Math.floor(config.speedLimit / engineMembers.length)
    )
    for (const task of engineMembers) {
      limited.set(task.id, minCap([share, task.dlLimit]))
    }
  }

  // A run completes once every task it started has finished. A participant
  // the user paused keeps the run open, so pausing a queue's downloads never
  // triggers its post-actions.
  const participants = input.participants.get(queue.id)
  if (
    !pendingWork &&
    !activeReleased &&
    participants !== undefined &&
    participants.size > 0 &&
    [...participants].every((taskId) => isFinished(input.tasks.get(taskId)))
  ) {
    actions.push({
      type: 'queueCompleted',
      queueId: queue.id,
      taskIds: [...participants],
    })
  }
}

function planLimits(
  input: QueuePlanInput,
  limited: ReadonlyMap<string, number>,
  actions: QueueAction[]
): void {
  for (const [taskId, bytes] of limited) {
    const task = input.tasks.get(taskId)
    if (!task) continue
    const applied = input.appliedLimits.get(taskId)
    if (applied?.gid === task.engineTaskId && applied.bytes === bytes) continue
    actions.push({ type: 'setLimit', taskId, gid: task.engineTaskId, bytes })
  }
  for (const [taskId, applied] of input.appliedLimits) {
    if (limited.has(taskId)) continue
    const task = input.tasks.get(taskId)
    actions.push({
      type: 'clearLimit',
      taskId,
      gid: task?.engineTaskId || applied.gid,
      bytes: task?.dlLimit ?? 0,
    })
  }
}
