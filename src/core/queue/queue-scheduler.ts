import { AsyncResource } from 'node:async_hooks'
import type { EngineAdapter } from '@core/engine/engine-adapter'
import type { EventBus } from '@core/events/event-bus'
import { getLogger } from '@core/logger'
import { Events } from '@shared/protocol/events'
import { type DownloadTask, TaskStatus } from '@shared/types/task'
import type { QueueTaskControls } from './queue-host-actions'
import {
  type AppliedSpeedLimit,
  isActiveTask,
  planQueueTick,
  type QueueAction,
  queueHasOpenWork,
} from './queue-planner'
import { computeNextStart } from './queue-schedule-clock'
import type { DownloadQueueService } from './queue-service'

const log = getLogger('queue-scheduler')

/** Longest time between evaluations; also bounds clock-jump recovery. */
export const QUEUE_TICK_MS = 60_000
/** Shortest timer delay, so a due-but-blocked queue cannot spin. */
const MIN_TIMER_MS = 1_000
/** How long a started task counts as active before its status is observed. */
export const PENDING_START_TIMEOUT_MS = 30_000
/** How long a task whose start or retry failed is skipped. */
export const START_FAILURE_BACKOFF_MS = 60_000
/** A wall/monotonic disagreement beyond this is logged as a clock jump. */
const CLOCK_JUMP_TOLERANCE_MS = 5_000
/** Evaluation passes per `evaluate()` call; later work waits for a tick. */
const MAX_PASSES = 5

type TimerHandle = ReturnType<typeof setTimeout>

/** A start or retry the scheduler issued whose effect is not yet observed. */
interface PendingStart {
  /** Monotonic time the start was issued. */
  issuedAt: number
  /** The task's status and engine task when the start was issued. A start
   *  takes effect once either differs: a task that dies between two engine
   *  polls goes straight from Paused to Error, and a retry replaces the
   *  engine task while the status stays Error. */
  status: TaskStatus
  engineTaskId: string
}

export interface QueueSchedulerDeps {
  service: DownloadQueueService
  controls: QueueTaskControls
  /** The engine's per-task speed limit; absent ⇒ queue speed limits are off. */
  adapterLimits?: Pick<EngineAdapter, 'setTaskSpeedLimit'>
  getTasks: () => readonly DownloadTask[]
  eventBus: Pick<EventBus, 'on' | 'off'>
  /** Resolves once startup restore finished (`waitForStartup`). */
  waitForReady: () => Promise<void>
  /** Whether the engine is Ready; evaluation is skipped otherwise. */
  isEngineReady: () => boolean
  now?: () => number
  monotonicNow?: () => number
  setTimer?: (callback: () => void, ms: number) => TimerHandle
  clearTimer?: (handle: TimerHandle) => void
}

/**
 * Drives download queues: starts and stops them on schedule, releases held
 * tasks into free slots, retries failures, applies queue speed limits, and
 * completes runs. Evaluation is single-flight; a request that arrives while
 * one is running marks it dirty and it runs again.
 *
 * Schedules use the host's local time zone. The timer never sleeps longer
 * than `QUEUE_TICK_MS` and every tick re-reads the wall clock, so a clock
 * jump or system sleep is corrected on the next tick; hosts call `wake()`
 * on system resume to correct it immediately.
 */
export class QueueScheduler {
  private readonly now: () => number
  private readonly monotonicNow: () => number
  private readonly setTimer: (callback: () => void, ms: number) => TimerHandle
  private readonly clearTimer: (handle: TimerHandle) => void

  private started = false
  /** Set once `start()` finished its startup work; gates evaluation. */
  private active = false
  private disposed = false
  private timer: TimerHandle | null = null
  private inFlight: Promise<void> | null = null
  private dirty = false
  private applying = false
  /** `runExclusive` operations pending or running; evaluation waits. */
  private suspensions = 0
  /** Serializes `runExclusive` operations. */
  private exclusiveTail: Promise<unknown> = Promise.resolve()
  private lastWall = 0
  private lastMonotonic = 0
  private unsubscribeService: (() => void) | null = null
  /**
   * The async context the scheduler was constructed in. Evaluations run in it
   * rather than in the context of whoever raised the signal: a TaskUpdated
   * emitted from inside a per-task mutation (a coalesced publish timer keeps
   * the context it was armed in) would otherwise make the scheduler start
   * tasks while holding that unrelated task's lock set, and every start
   * would be rejected as a nested lock extension.
   */
  private readonly detachedScope = new AsyncResource('queue-scheduler')

  private readonly pendingStarts = new Map<string, PendingStart>()
  /** taskId → wall time until which starts are skipped. */
  private readonly deferredStarts = new Map<string, number>()
  /** queueId → tasks the scheduler started during the current run. */
  private readonly participants = new Map<string, Set<string>>()
  private readonly appliedLimits = new Map<string, AppliedSpeedLimit>()
  /** Queues observed running at the previous evaluation. */
  private readonly runningQueues = new Set<string>()

  constructor(private readonly deps: QueueSchedulerDeps) {
    this.now = deps.now ?? Date.now
    this.monotonicNow = deps.monotonicNow ?? (() => performance.now())
    this.setTimer =
      deps.setTimer ?? ((callback, ms) => setTimeout(callback, ms))
    this.clearTimer = deps.clearTimer ?? ((handle) => clearTimeout(handle))
  }

  /**
   * Waits for startup, backfills membership, resumes queues persisted as
   * running, starts `startOnAppStartup` queues, fires due schedules, and
   * begins listening for task and engine changes.
   */
  async start(): Promise<void> {
    if (this.started || this.disposed) return
    this.started = true
    await this.deps.waitForReady()
    if (this.disposed) return
    const { service } = this.deps
    service.reconcileMembership(this.deps.getTasks())
    const queues = service.listQueues()
    this.stopIdleResumedQueues(queues)
    for (const queue of queues) {
      if (!queue.runtime.running && queue.config.startOnAppStartup) {
        service.startQueue(queue.id, 'startup')
      }
    }
    this.deps.eventBus.on(Events.TaskUpdated, this.onSignal)
    this.deps.eventBus.on(Events.EngineStateChanged, this.onSignal)
    this.deps.eventBus.on(Events.EngineRecovered, this.onSignal)
    this.unsubscribeService = service.onChange((kind) => {
      if (kind !== 'description' && !this.applying) this.onSignal()
    })
    this.lastWall = this.now()
    this.lastMonotonic = this.monotonicNow()
    this.active = true
    await this.evaluate()
  }

  /**
   * A queue persisted as running whose run has nothing left (every task it
   * released finished before the restart, and nothing is held or retryable)
   * cannot complete: the tasks that took part are no longer known. It is
   * stopped silently, without `QueueCompleted` or post-actions, rather than
   * running a power action at app startup.
   */
  private stopIdleResumedQueues(
    queues: ReturnType<DownloadQueueService['listQueues']>
  ): void {
    const tasks = new Map(this.deps.getTasks().map((task) => [task.id, task]))
    for (const queue of queues) {
      if (!queue.runtime.running) continue
      const members = this.deps.service.listEntries(queue.id)
      if (queueHasOpenWork(queue.config, members, tasks)) continue
      log.info({ queueId: queue.id }, 'stopping idle resumed queue')
      this.deps.service.stopQueue(queue.id)
    }
  }

  /** Re-evaluates now, for example after the system resumes from sleep. */
  wake(): void {
    if (!this.active || this.disposed) return
    void this.evaluate()
  }

  dispose(): void {
    this.disposed = true
    if (this.timer) this.clearTimer(this.timer)
    this.timer = null
    this.deps.eventBus.off(Events.TaskUpdated, this.onSignal)
    this.deps.eventBus.off(Events.EngineStateChanged, this.onSignal)
    this.deps.eventBus.off(Events.EngineRecovered, this.onSignal)
    this.unsubscribeService?.()
    this.unsubscribeService = null
  }

  /** Single-flight evaluation; resolves when no further pass is pending.
   *  A no-op before `start()` (startup restore may still be running). */
  evaluate(): Promise<void> {
    if (this.disposed || !this.active) return Promise.resolve()
    // `runExclusive` evaluates once its operations settle.
    if (this.suspensions > 0) return Promise.resolve()
    if (this.inFlight) {
      this.dirty = true
      return this.inFlight
    }
    const run = async (): Promise<void> => {
      let passes = 0
      do {
        this.dirty = false
        passes++
        try {
          await this.evaluateOnce()
        } catch (err) {
          log.error({ err }, 'queue evaluation failed')
        }
      } while (
        this.dirty &&
        !this.disposed &&
        this.suspensions === 0 &&
        passes < MAX_PASSES
      )
    }
    this.inFlight = this.detachedScope.runInAsyncScope(run).finally(() => {
      this.inFlight = null
      this.arm()
    })
    return this.inFlight
  }

  /**
   * Runs `operation` with evaluation suspended. An evaluation already in
   * flight finishes first (including the starts it issued); no plan is made
   * or applied until `operation` settles, then the scheduler evaluates
   * once. Operations run one at a time. Pause all and Resume all use this
   * so no queue releases a task while they change queues and tasks.
   */
  runExclusive<T>(operation: () => Promise<T>): Promise<T> {
    this.suspensions++
    const run = async (): Promise<T> => {
      while (this.inFlight) await this.inFlight
      return operation()
    }
    const result = this.exclusiveTail.then(run, run)
    this.exclusiveTail = result.then(
      () => {},
      () => {}
    )
    return result.finally(() => {
      this.suspensions--
      if (this.suspensions === 0) void this.evaluate()
    })
  }

  /**
   * Pauses a member its queue holds (`waiting`) outside a plan, as a `hold`
   * action would: the pending start, if any, is dropped.
   */
  async holdTask(taskId: string): Promise<void> {
    this.pendingStarts.delete(taskId)
    await this.deps.controls.hold(taskId)
  }

  /**
   * Forgets the pending starts of members held outside a plan. A start the
   * engine accepted but whose status was never observed would otherwise
   * occupy a queue slot until `PENDING_START_TIMEOUT_MS` after a restart.
   */
  forgetPendingStarts(taskIds: Iterable<string>): void {
    for (const taskId of taskIds) this.pendingStarts.delete(taskId)
  }

  private readonly onSignal = (): void => {
    if (!this.disposed) void this.evaluate()
  }

  private observeClock(): void {
    const wall = this.now()
    const monotonic = this.monotonicNow()
    const drift = wall - this.lastWall - (monotonic - this.lastMonotonic)
    if (this.lastMonotonic !== 0 && Math.abs(drift) > CLOCK_JUMP_TOLERANCE_MS) {
      log.info({ driftMs: Math.round(drift) }, 'wall clock jumped')
    }
    this.lastWall = wall
    this.lastMonotonic = monotonic
  }

  private async evaluateOnce(): Promise<void> {
    if (this.disposed) return
    this.observeClock()
    if (!this.deps.isEngineReady()) return
    const now = this.now()
    const { service } = this.deps
    const tasks = new Map(this.deps.getTasks().map((task) => [task.id, task]))
    // Pruning may hold entries again, so it runs before entries are read.
    this.prunePending(tasks, now)
    const queues = service.listQueues()
    const entries = service.listEntries()
    this.syncRuns(queues, entries, tasks)

    const actions = planQueueTick({
      queues,
      entries,
      tasks,
      pendingStarts: new Set(this.pendingStarts.keys()),
      deferredStarts: new Set(this.deferredStarts.keys()),
      participants: this.participants,
      appliedLimits: this.appliedLimits,
      now,
    })
    if (actions.length === 0) return
    this.applying = true
    try {
      for (const action of actions) {
        await this.apply(action, tasks)
      }
    } finally {
      this.applying = false
    }
  }

  /** Tracks run boundaries: a queue seen starting begins a new run whose
   *  participants are its live released members (a run resumed after a
   *  restart keeps the tasks it had released). */
  private syncRuns(
    queues: ReturnType<DownloadQueueService['listQueues']>,
    entries: ReturnType<DownloadQueueService['listEntries']>,
    tasks: ReadonlyMap<string, DownloadTask>
  ): void {
    const running = new Set(
      queues.filter((queue) => queue.runtime.running).map((queue) => queue.id)
    )
    for (const queueId of this.runningQueues) {
      if (!running.has(queueId)) this.participants.delete(queueId)
    }
    for (const queueId of running) {
      if (this.runningQueues.has(queueId)) continue
      const seeded = new Set<string>()
      for (const entry of entries) {
        if (entry.queueId !== queueId || entry.state !== 'released') continue
        const task = tasks.get(entry.taskId)
        if (task && isActiveTask(task)) seeded.add(task.id)
      }
      this.participants.set(queueId, seeded)
    }
    this.runningQueues.clear()
    for (const queueId of running) this.runningQueues.add(queueId)
  }

  private prunePending(
    tasks: ReadonlyMap<string, DownloadTask>,
    now: number
  ): void {
    const monotonic = this.monotonicNow()
    for (const [taskId, pending] of this.pendingStarts) {
      const task = tasks.get(taskId)
      if (
        !task ||
        task.status !== pending.status ||
        task.engineTaskId !== pending.engineTaskId
      ) {
        this.pendingStarts.delete(taskId)
      } else if (monotonic - pending.issuedAt >= PENDING_START_TIMEOUT_MS) {
        // The start never took effect; hold the task again and back off.
        this.pendingStarts.delete(taskId)
        this.deferredStarts.set(taskId, now + START_FAILURE_BACKOFF_MS)
        if (task.status === TaskStatus.Paused) {
          this.deps.service.setEntryStates([taskId], 'waiting')
        }
      }
    }
    for (const [taskId, until] of this.deferredStarts) {
      if (now >= until || !tasks.has(taskId)) this.deferredStarts.delete(taskId)
    }
  }

  private async apply(
    action: QueueAction,
    tasks: ReadonlyMap<string, DownloadTask>
  ): Promise<void> {
    const { service, controls } = this.deps
    switch (action.type) {
      case 'queueStarted':
        service.startQueue(action.queueId, action.by, action.key)
        this.dirty = true
        return
      case 'queueStopped':
        service.stopQueue(action.queueId)
        this.dirty = true
        return
      case 'queueCompleted': {
        const { completed, postActions } = service.completeQueue(
          action.queueId,
          action.taskIds
        )
        if (completed) {
          this.participants.delete(action.queueId)
          this.runningQueues.delete(action.queueId)
          void postActions
        }
        return
      }
      case 'start':
      case 'retry': {
        const { taskId } = action
        if (action.type === 'start')
          service.setEntryStates([taskId], 'released')
        else service.recordRetry(taskId)
        const task = tasks.get(taskId)
        this.pendingStarts.set(taskId, {
          issuedAt: this.monotonicNow(),
          status: task?.status ?? TaskStatus.Paused,
          engineTaskId: task?.engineTaskId ?? '',
        })
        this.participants.get(action.queueId)?.add(taskId)
        try {
          await (action.type === 'start'
            ? controls.start(taskId)
            : controls.retry(taskId))
        } catch (err) {
          log.warn({ err, taskId, action: action.type }, 'queue start failed')
          this.pendingStarts.delete(taskId)
          this.deferredStarts.set(taskId, this.now() + START_FAILURE_BACKOFF_MS)
          if (action.type === 'start') {
            service.setEntryStates([taskId], 'waiting')
          }
        }
        return
      }
      case 'hold':
        service.setEntryStates([action.taskId], 'waiting')
        this.pendingStarts.delete(action.taskId)
        if (!action.pauseEngine) return
        try {
          await controls.hold(action.taskId)
        } catch (err) {
          log.warn({ err, taskId: action.taskId }, 'queue hold failed')
        }
        return
      case 'setLimit':
        // Recorded even on failure so a rejected gid is not retried every
        // pass; a gid change or a new share re-applies it.
        this.appliedLimits.set(action.taskId, {
          gid: action.gid,
          bytes: action.bytes,
        })
        await this.setLimit(action.gid, action.bytes)
        return
      case 'clearLimit':
        this.appliedLimits.delete(action.taskId)
        if (tasks.get(action.taskId)?.engineTaskId) {
          await this.setLimit(action.gid, action.bytes)
        }
        return
    }
  }

  private async setLimit(gid: string, bytes: number): Promise<void> {
    try {
      await this.deps.adapterLimits?.setTaskSpeedLimit?.(gid, {
        download: bytes,
      })
    } catch (err) {
      log.debug({ err, gid }, 'queue speed limit not applied')
    }
  }

  /** Sleeps until the next schedule boundary, at most `QUEUE_TICK_MS`. */
  private arm(): void {
    if (this.disposed || !this.active) return
    if (this.timer) this.clearTimer(this.timer)
    const now = this.now()
    let next = now + QUEUE_TICK_MS
    for (const queue of this.deps.service.listQueues()) {
      const start = computeNextStart(queue.config.schedule, queue.runtime, now)
      if (start !== null) next = Math.min(next, start)
      if (queue.runtime.running && queue.runtime.scheduledStopAt !== null) {
        next = Math.min(next, queue.runtime.scheduledStopAt)
      }
    }
    for (const until of this.deferredStarts.values()) {
      next = Math.min(next, until)
    }
    const delay = Math.min(QUEUE_TICK_MS, Math.max(MIN_TIMER_MS, next - now))
    this.timer = this.setTimer(() => {
      this.timer = null
      void this.evaluate()
    }, delay)
  }
}
