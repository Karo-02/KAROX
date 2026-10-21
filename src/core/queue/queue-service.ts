import { randomUUID } from 'node:crypto'
import { getLogger } from '@core/logger'
import type { QueueAdmission } from '@core/task/create-task-handler'
import { isMainQueueLabel } from '@shared/constants/main-queue-labels'
import { type EventChannel, Events } from '@shared/protocol/events'
import {
  type CreateQueueRequest,
  DEFAULT_QUEUE_CONFIG,
  type DownloadQueueConfig,
  type DownloadQueueView,
  downloadQueueConfigInputSchema,
  MAIN_QUEUE_ID,
  MAX_QUEUES,
  type QueueCompletedPayload,
  type QueueEntry,
  type QueueEntryState,
  type QueueErrorCode,
  type QueueHostCapabilities,
  type QueueMoveDirection,
  type QueueRuntime,
  type QueuesSnapshot,
  type UpdateQueueRequest,
} from '@shared/schemas/download-queue'
import { type DownloadTask, TaskStatus } from '@shared/types/task'
import type { QueueHostActions } from './queue-host-actions'
import {
  canBeQueueHeld,
  isActiveTask,
  queueHasStartableWork,
} from './queue-planner'
import type { DownloadQueueRecord, QueueRepository } from './queue-repository'
import {
  computeNextStart,
  computeStopAt,
  scheduleKey,
} from './queue-schedule-clock'

const log = getLogger('download-queue')

/** `Events.QueuesChanged` is coalesced over this window. */
export const QUEUES_CHANGED_COALESCE_MS = 100

export type QueueResult<T = undefined> =
  | { ok: true; value: T }
  | { ok: false; code: QueueErrorCode }

/** What a mutation touched; the scheduler re-plans on all but descriptions. */
export type QueueChangeKind = 'config' | 'runtime' | 'entries' | 'description'

export type QueueStartedBy = NonNullable<QueueRuntime['startedBy']>

export interface DownloadQueueServiceDeps {
  repository: QueueRepository
  eventBus: { emit(channel: EventChannel, ...args: unknown[]): void }
  host: QueueHostActions
  /** Current tasks (`taskManager.getAll()`); used to decide which members a
   *  queue start or a held assignment may hold. Absent ⇒ none are held. */
  getTasks?: () => readonly DownloadTask[]
  now?: () => number
  createQueueId?: () => string
}

function ok(): QueueResult
function ok<T>(value: T): QueueResult<T>
function ok<T>(value?: T): QueueResult<T | undefined> {
  return { ok: true, value }
}

function fail<T = undefined>(code: QueueErrorCode): QueueResult<T> {
  return { ok: false, code }
}

function normalizedName(name: string): string {
  return name.trim().toLocaleLowerCase()
}

/**
 * Download queues: definitions, task membership, run state, and the
 * renderer-facing snapshot. Every mutation bumps the snapshot revision and
 * emits a coalesced `Events.QueuesChanged`. Engine effects (starting,
 * holding, retrying tasks) belong to `QueueScheduler`, which subscribes with
 * `onChange` and re-plans.
 */
export class DownloadQueueService implements QueueAdmission {
  private revision = 0
  private changedTimer: ReturnType<typeof setTimeout> | null = null
  private readonly listeners = new Set<(kind: QueueChangeKind) => void>()
  /**
   * Queues Pause all stopped and Resume all may restart. In memory only: an
   * app restart forgets it, and the queues then follow their own startup
   * and schedule settings. Any other start, stop, completion, or deletion of
   * a queue removes it.
   */
  private readonly stoppedByPauseAll = new Set<string>()
  private readonly repository: QueueRepository
  private readonly now: () => number

  constructor(private readonly deps: DownloadQueueServiceDeps) {
    this.repository = deps.repository
    this.now = deps.now ?? Date.now
  }

  // ── Reads ──

  capabilities(): QueueHostCapabilities {
    return this.deps.host.capabilities()
  }

  listQueues(): DownloadQueueRecord[] {
    return this.repository.listQueues()
  }

  getQueue(queueId: string): DownloadQueueRecord | null {
    return this.repository.getQueue(queueId)
  }

  listEntries(queueId?: string): QueueEntry[] {
    return this.repository.listEntries(queueId)
  }

  getEntry(taskId: string): QueueEntry | null {
    return this.repository.getEntry(taskId)
  }

  /** Whether a queue is holding the task (`waiting`) until it releases it. */
  isHeld(taskId: string): boolean {
    return this.repository.getEntry(taskId)?.state === 'waiting'
  }

  getTaskDescription(taskId: string): string {
    return this.repository.getDescription(taskId)
  }

  snapshot(): QueuesSnapshot {
    const now = this.now()
    return {
      revision: this.revision,
      queues: this.repository.listQueues().map((queue) => toView(queue, now)),
      entries: this.repository.listEntries(),
      capabilities: this.capabilities(),
    }
  }

  /** Subscribes to mutations; returns the unsubscribe function. */
  onChange(listener: (kind: QueueChangeKind) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  // ── Queue definitions ──

  async createQueue(
    request: CreateQueueRequest
  ): Promise<QueueResult<DownloadQueueRecord>> {
    const queues = this.repository.listQueues()
    if (queues.length >= MAX_QUEUES) return fail('limitReached')
    if (isMainQueueLabel(request.name)) return fail('nameReserved')
    if (this.isNameTaken(queues, request.name, null)) return fail('nameTaken')
    const config = await this.prepareConfig(
      { ...DEFAULT_QUEUE_CONFIG, ...request, name: request.name.trim() },
      request
    )
    if (!config.ok) return config
    try {
      const queue = this.repository.insertQueue({
        id: this.deps.createQueueId?.() ?? randomUUID(),
        config: config.value,
        now: this.now(),
      })
      this.changed('config')
      return ok(queue)
    } catch (err) {
      log.warn({ err }, 'create queue failed')
      return fail('unavailable')
    }
  }

  async updateQueue(request: UpdateQueueRequest): Promise<QueueResult> {
    const queue = this.repository.getQueue(request.queueId)
    if (!queue) return fail('notFound')
    const { patch } = request
    if (queue.builtin && patch.name !== undefined) {
      return fail('builtinImmutable')
    }
    if (patch.name !== undefined && isMainQueueLabel(patch.name)) {
      return fail('nameReserved')
    }
    if (
      patch.name !== undefined &&
      this.isNameTaken(this.repository.listQueues(), patch.name, queue.id)
    ) {
      return fail('nameTaken')
    }
    const config = await this.prepareConfig(
      {
        ...queue.config,
        ...patch,
        ...(patch.name === undefined ? {} : { name: patch.name.trim() }),
      },
      patch
    )
    if (!config.ok) return config
    try {
      this.repository.updateQueueConfig(queue.id, config.value, this.now())
      if (queue.runtime.running && patch.schedule !== undefined) {
        // Keep the running window consistent with the edited schedule.
        this.repository.updateQueueRuntime(
          queue.id,
          {
            ...queue.runtime,
            scheduledStopAt: computeStopAt(config.value.schedule, this.now()),
          },
          this.now()
        )
      }
      this.changed('config')
      return ok()
    } catch (err) {
      log.warn({ err, queueId: queue.id }, 'update queue failed')
      return fail('unavailable')
    }
  }

  /** Deletes a queue; its members move to Main in one transaction. */
  deleteQueue(queueId: string): QueueResult {
    const queue = this.repository.getQueue(queueId)
    if (!queue) return fail('notFound')
    if (queue.builtin) return fail('builtinImmutable')
    this.stoppedByPauseAll.delete(queueId)
    try {
      if (this.repository.deleteQueueMovingEntries(queueId) === null) {
        return fail('notFound')
      }
      this.changed('entries')
      return ok()
    } catch (err) {
      log.warn({ err, queueId }, 'delete queue failed')
      return fail('unavailable')
    }
  }

  // ── Run state ──

  /**
   * Starts a queue: resets retry counts, holds every unfinished member that
   * is not running (so the run processes all its files), and arms the
   * scheduled stop. `key` is the schedule occurrence that started it.
   */
  startQueue(queueId: string, by: QueueStartedBy, key?: string): QueueResult {
    const queue = this.repository.getQueue(queueId)
    if (!queue) return fail('notFound')
    this.stoppedByPauseAll.delete(queueId)
    const now = this.now()
    const tasks = new Map(
      (this.deps.getTasks?.() ?? []).map((task) => [task.id, task])
    )
    const toHold = this.repository
      .listEntries(queueId)
      .filter((entry) => {
        if (entry.state === 'waiting') return false
        const task = tasks.get(entry.taskId)
        return (
          task !== undefined &&
          canBeQueueHeld(task) &&
          !isActiveTask(task) &&
          (task.status === TaskStatus.Paused ||
            task.status === TaskStatus.Error)
        )
      })
      .map((entry) => entry.taskId)
    this.repository.resetAttempts(queueId)
    this.repository.setEntryState(toHold, 'waiting')
    this.repository.updateQueueRuntime(
      queueId,
      {
        running: true,
        startedBy: by,
        scheduledStopAt: computeStopAt(queue.config.schedule, now),
        lastScheduleKey:
          key ??
          scheduleKey(queue.config.schedule, now) ??
          queue.runtime.lastScheduleKey,
      },
      now
    )
    log.info({ queueId, by, held: toHold.length }, 'queue started')
    this.changed('runtime')
    return ok()
  }

  /**
   * Stops a queue. The scheduler then holds the members it released;
   * user-controlled members keep running. Stopping inside a scheduled window
   * consumes that occurrence so the schedule does not restart it.
   */
  stopQueue(queueId: string): QueueResult {
    const queue = this.repository.getQueue(queueId)
    if (!queue) return fail('notFound')
    this.stoppedByPauseAll.delete(queueId)
    this.writeStopped(queue)
    log.info({ queueId }, 'queue stopped')
    this.changed('runtime')
    return ok()
  }

  /**
   * Pause all's queue half: stops every running queue as the user's Stop
   * would — no `QueueCompleted`, no post-actions — and remembers it for
   * `restartPauseAllQueues`. Every released member that is live or paused
   * goes back to `waiting`, keeping its position, so starting the queue
   * again resumes it in order. Returns those members; the caller pauses
   * them without marking them user-controlled.
   */
  stopAllQueuesForPauseAll(): Set<string> {
    const tasks = new Map(
      (this.deps.getTasks?.() ?? []).map((task) => [task.id, task])
    )
    const stopped: string[] = []
    for (const queue of this.repository.listQueues()) {
      if (!queue.runtime.running) continue
      this.writeStopped(queue)
      this.stoppedByPauseAll.add(queue.id)
      stopped.push(queue.id)
    }
    // Stopped queues hold what they released (the scheduler would on its
    // next pass); hold it now so Pause all does not mark it user-controlled.
    const held = this.repository
      .listEntries()
      .filter((entry) => {
        if (entry.state !== 'released') return false
        const task = tasks.get(entry.taskId)
        return (
          task !== undefined &&
          canBeQueueHeld(task) &&
          (isActiveTask(task) || task.status === TaskStatus.Paused)
        )
      })
      .map((entry) => entry.taskId)
    this.repository.setEntryState(held, 'waiting')
    if (stopped.length > 0 || held.length > 0) {
      log.info(
        { queues: stopped.length, held: held.length },
        'queues stopped by pause all'
      )
      this.changed('runtime')
    }
    return new Set(held)
  }

  /**
   * Resume all's queue half: restarts the queues Pause all stopped that
   * still exist, are stopped, and have work, then forgets them all.
   * Returns the restarted queue ids.
   */
  restartPauseAllQueues(): string[] {
    const tasks = new Map(
      (this.deps.getTasks?.() ?? []).map((task) => [task.id, task])
    )
    const restarted: string[] = []
    for (const queueId of [...this.stoppedByPauseAll]) {
      const queue = this.repository.getQueue(queueId)
      if (
        queue &&
        !queue.runtime.running &&
        queueHasStartableWork(
          queue.config,
          this.repository.listEntries(queueId),
          tasks
        ) &&
        this.startQueue(queueId, 'user').ok
      ) {
        restarted.push(queueId)
      }
    }
    this.stoppedByPauseAll.clear()
    return restarted
  }

  /**
   * Marks a running queue complete: stops it, emits `Events.QueueCompleted`,
   * and runs its post-actions. Returns `false` (and does nothing) when the
   * queue is not running, so a run completes at most once.
   */
  completeQueue(
    queueId: string,
    taskIds: readonly string[]
  ): { completed: boolean; postActions: Promise<void> } {
    const queue = this.repository.getQueue(queueId)
    if (!queue?.runtime.running) {
      return { completed: false, postActions: Promise.resolve() }
    }
    this.stoppedByPauseAll.delete(queueId)
    this.writeStopped(queue)
    log.info({ queueId, tasks: taskIds.length }, 'queue completed')
    this.changed('runtime')
    const payload: QueueCompletedPayload = {
      queueId,
      name: queue.config.name,
    }
    this.deps.eventBus.emit(Events.QueueCompleted, payload)
    return {
      completed: true,
      postActions: this.runPostActions(queue.config, queueId, [...taskIds]),
    }
  }

  // ── Membership ──

  /**
   * Moves tasks into a queue. With `hold`, paused tasks the queue can hold
   * become `waiting`. A task moving between queues keeps being held when it
   * was held; a task the old queue had released becomes user-controlled.
   */
  assignTasks(
    taskIds: readonly string[],
    queueId: string,
    options: { hold?: boolean } = {}
  ): QueueResult {
    if (!this.repository.getQueue(queueId)) return fail('notFound')
    const tasks = new Map(
      (this.deps.getTasks?.() ?? []).map((task) => [task.id, task])
    )
    let changed = 0
    for (const taskId of new Set(taskIds)) {
      const existing = this.repository.getEntry(taskId)
      const task = tasks.get(taskId)
      let state: QueueEntryState
      if (
        options.hold === true &&
        task !== undefined &&
        canBeQueueHeld(task) &&
        task.status === TaskStatus.Paused
      ) {
        state = 'waiting'
      } else if (existing?.queueId === queueId) {
        state = existing.state
      } else {
        state = existing?.state === 'waiting' ? 'waiting' : 'manual'
      }
      if (this.upsert(taskId, queueId, state)) changed++
    }
    if (changed === 0) return fail('notFound')
    this.changed('entries')
    return ok()
  }

  moveEntries(
    taskIds: readonly string[],
    direction: QueueMoveDirection
  ): QueueResult {
    if (!taskIds.some((taskId) => this.repository.getEntry(taskId))) {
      return fail('notFound')
    }
    this.repository.moveEntries(taskIds, direction)
    this.changed('entries')
    return ok()
  }

  /** Moves tasks back to Main. Tasks already in Main cannot be removed. */
  removeTasksFromQueue(taskIds: readonly string[]): QueueResult {
    const entries = taskIds.map((taskId) => this.repository.getEntry(taskId))
    if (entries.some((entry) => entry === null)) return fail('notFound')
    if (entries.some((entry) => entry?.queueId === MAIN_QUEUE_ID)) {
      return fail('builtinImmutable')
    }
    return this.assignTasks(taskIds, MAIN_QUEUE_ID)
  }

  /**
   * `QueueAdmission` for newly created tasks. An unknown queue falls back to
   * Main. Throws only when the task row does not exist.
   */
  assign(
    taskId: string,
    admission: {
      queueId?: string
      state: 'waiting' | 'manual'
      description?: string
    }
  ): void {
    let queueId = admission.queueId ?? MAIN_QUEUE_ID
    if (!this.repository.getQueue(queueId)) {
      log.warn({ taskId, queueId }, 'unknown queue; admitting task to Main')
      queueId = MAIN_QUEUE_ID
    }
    this.repository.upsertEntry(taskId, queueId, admission.state)
    if (admission.description) {
      this.repository.setDescription(taskId, admission.description)
    }
    this.changed('entries')
  }

  /** The user paused or resumed the task: the queue stops controlling it. */
  noteUserControl(taskId: string, _action: 'pause' | 'resume'): void {
    const entry = this.repository.getEntry(taskId)
    if (!entry || entry.state === 'manual') return
    this.repository.setEntryState([taskId], 'manual')
    this.changed('entries')
  }

  /** Appends tasks without an entry to Main (startup reconciliation). */
  reconcileMembership(tasks: readonly Pick<DownloadTask, 'id'>[]): string[] {
    const added = this.repository.backfillMissing(tasks.map((task) => task.id))
    if (added.length > 0) {
      log.info({ count: added.length }, 'backfilled queue membership')
      this.changed('entries')
    }
    return added
  }

  // ── Scheduler bookkeeping ──

  /** Sets entry states on the scheduler's behalf. */
  setEntryStates(taskIds: readonly string[], state: QueueEntryState): void {
    if (taskIds.length === 0) return
    if (this.repository.setEntryState(taskIds, state) > 0) {
      this.changed('entries')
    }
  }

  /** Counts a retry and marks the entry released. */
  recordRetry(taskId: string): void {
    this.repository.incrementAttempts(taskId)
    this.repository.setEntryState([taskId], 'released')
    this.changed('entries')
  }

  // ── Descriptions ──

  setTaskDescription(taskId: string, description: string): QueueResult {
    try {
      if (!this.repository.setDescription(taskId, description)) {
        return fail('notFound')
      }
    } catch (err) {
      log.warn({ err, taskId }, 'set task description failed')
      return fail('invalid')
    }
    this.changed('description')
    return ok()
  }

  dispose(): void {
    if (this.changedTimer) clearTimeout(this.changedTimer)
    this.changedTimer = null
    this.listeners.clear()
  }

  // ── Internals ──

  private upsert(
    taskId: string,
    queueId: string,
    state: QueueEntryState
  ): boolean {
    try {
      this.repository.upsertEntry(taskId, queueId, state)
      return true
    } catch (err) {
      log.debug({ err, taskId, queueId }, 'queue entry not written')
      return false
    }
  }

  private writeStopped(queue: DownloadQueueRecord): void {
    const now = this.now()
    this.repository.updateQueueRuntime(
      queue.id,
      {
        running: false,
        startedBy: null,
        scheduledStopAt: null,
        lastScheduleKey:
          scheduleKey(queue.config.schedule, now) ??
          queue.runtime.lastScheduleKey,
      },
      now
    )
  }

  private isNameTaken(
    queues: readonly DownloadQueueRecord[],
    name: string,
    exceptId: string | null
  ): boolean {
    const wanted = normalizedName(name)
    return queues.some(
      (queue) =>
        queue.id !== exceptId &&
        queue.config.name !== null &&
        normalizedName(queue.config.name) === wanted
    )
  }

  /**
   * Validates a merged configuration, canonicalizes a changed default save
   * directory, and rejects post-actions this host cannot perform.
   */
  private async prepareConfig(
    merged: DownloadQueueConfig,
    changed: Partial<DownloadQueueConfig>
  ): Promise<QueueResult<DownloadQueueConfig>> {
    const parsed = downloadQueueConfigInputSchema.safeParse(merged)
    if (!parsed.success) return fail('invalid')
    const config: DownloadQueueConfig = parsed.data
    if (changed.postActions !== undefined) {
      const capabilities = this.capabilities()
      const { openPath, power } = config.postActions
      if (
        (openPath !== null && !capabilities.openPath) ||
        (power !== 'none' && !capabilities.powerActions.includes(power))
      ) {
        return fail('unsupportedAction')
      }
    }
    if (changed.defaultSaveDir !== undefined && config.defaultSaveDir) {
      try {
        config.defaultSaveDir = await this.deps.host.resolveDirectory(
          config.defaultSaveDir
        )
      } catch {
        return fail('invalidDirectory')
      }
    }
    return ok(config)
  }

  private async runPostActions(
    config: DownloadQueueConfig,
    queueId: string,
    taskIds: string[]
  ): Promise<void> {
    const capabilities = this.capabilities()
    const { openPath, power } = config.postActions
    if (openPath !== null && capabilities.openPath && this.deps.host.openPath) {
      try {
        await this.deps.host.openPath(openPath)
      } catch (err) {
        log.warn({ err, queueId }, 'queue open-path action failed')
      }
    }
    if (
      power !== 'none' &&
      capabilities.powerActions.includes(power) &&
      this.deps.host.requestPowerAction
    ) {
      // The completion controller waits for every task it is given and
      // treats failed or paused tasks as unfinished, so it only receives the
      // run's downloads that still exist and finished successfully.
      const tasks = new Map(
        (this.deps.getTasks?.() ?? []).map((task) => [task.id, task])
      )
      const completed = taskIds.filter((taskId) => {
        const status = tasks.get(taskId)?.status
        return status === TaskStatus.Completed || status === TaskStatus.Seeding
      })
      if (completed.length === 0) {
        log.info(
          { queueId, power },
          'queue power action skipped: no completed downloads'
        )
        return
      }
      try {
        await this.deps.host.requestPowerAction(power, {
          queueId,
          taskIds: completed,
        })
      } catch (err) {
        log.warn({ err, queueId, power }, 'queue power action failed')
      }
    }
  }

  private changed(kind: QueueChangeKind): void {
    this.revision++
    for (const listener of this.listeners) {
      try {
        listener(kind)
      } catch (err) {
        log.warn({ err }, 'queue change listener failed')
      }
    }
    if (this.changedTimer) return
    this.changedTimer = setTimeout(() => {
      this.changedTimer = null
      this.deps.eventBus.emit(Events.QueuesChanged)
    }, QUEUES_CHANGED_COALESCE_MS)
  }
}

function toView(queue: DownloadQueueRecord, now: number): DownloadQueueView {
  const { schedule } = queue.config
  const nextStartAt = computeNextStart(schedule, queue.runtime, now)
  const nextStopAt = queue.runtime.running
    ? queue.runtime.scheduledStopAt
    : nextStartAt === null
      ? null
      : computeStopAt(schedule, nextStartAt)
  return {
    id: queue.id,
    builtin: queue.builtin,
    order: queue.order,
    config: queue.config,
    runtime: queue.runtime,
    nextStartAt,
    nextStopAt,
  }
}
