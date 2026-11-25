import type {
  CompletionAction,
  CompletionShutdownState,
} from '@shared/schemas/completion-shutdown'
import {
  type DownloadTask,
  TaskStatus,
  TransitionPhase,
} from '@shared/types/task'

export interface ShutdownPreparation {
  drain(): Promise<void>
  hasIncomingWork(): boolean
  release(): void
}

export type CompletionOrigin = 'manual' | 'queue'

/** Every field is present in snapshots the controller produces. */
export type CompletionShutdownSnapshot = Required<CompletionShutdownState>

/** The arm the controller is about to act on, passed to `save`. */
export interface CompletionActionContext {
  action: CompletionAction
  origin: CompletionOrigin
  queueId: string | null
  /** Manual arms: the enrolled participants. Queue arms: exactly the armed ids. */
  taskIds: readonly string[]
}

export type CompletionArmRejection =
  | 'disposed'
  | 'unsupported'
  | 'invalid'
  | 'requested'
  | 'manualActive'

/** An arm request refused before any state changed. */
export class CompletionArmRejectedError extends Error {
  constructor(readonly reason: CompletionArmRejection) {
    super(`Completion action rejected: ${reason}`)
    this.name = 'CompletionArmRejectedError'
  }
}

interface CommonDependencies {
  getTasks(): DownloadTask[]
  isReady(): boolean
  /** Authorizes `action` (and waits for startup) before an arm starts waiting. */
  probe(action: CompletionAction): Promise<void>
  prepare(): ShutdownPreparation
  save(context: CompletionActionContext): Promise<void>
  onState(state: CompletionShutdownSnapshot): void
  onError(error: unknown): void
}

interface ActionDependencies {
  /** Actions this host can perform. `shutdown` here maps to `state.supported`. */
  supportedActions: readonly CompletionAction[]
  /** Invokes the fixed platform action for the armed action. */
  perform(action: CompletionAction): Promise<void>
}

/** Shutdown-only hosts written before `perform` existed. */
interface LegacyShutdownDependencies {
  supported: boolean
  requestShutdown(): Promise<void>
}

type Dependencies = CommonDependencies &
  (ActionDependencies | LegacyShutdownDependencies)

function actionDependencies(deps: Dependencies): ActionDependencies {
  if ('perform' in deps) return deps
  return {
    supportedActions: deps.supported ? ['shutdown'] : [],
    perform: async (action) => {
      if (action !== 'shutdown')
        throw new Error(`The ${action} action is unavailable on this host`)
      await deps.requestShutdown()
    },
  }
}

interface Arm {
  action: CompletionAction
  origin: CompletionOrigin
  queueId: string | null
}

const COUNTDOWN_MS = 60_000
/** Phases of an arm that is active but has not invoked its action yet. */
const PENDING_PHASES: readonly CompletionShutdownState['phase'][] = [
  'waiting',
  'countdown',
  'preparing',
]

function isFinished(task: DownloadTask): boolean {
  return (
    (task.status === TaskStatus.Completed ||
      task.status === TaskStatus.Seeding) &&
    task.transitionPhase === TransitionPhase.Idle
  )
}

/**
 * Process-local, one-shot intent. Neither restored history nor an empty queue arms it.
 *
 * Two arm kinds share one countdown -> drain/save -> requested pipeline:
 * - Manual (`setEnabled`): every non-historical task participates, including
 *   tasks added later.
 * - Queue (`armForTasks`): exactly the given task ids participate; other tasks,
 *   paused or active, never gate readiness.
 *
 * Precedence (only one arm exists at a time). An explicit user intent is
 * never discarded by an automatic one. "Pending" below means authorizing,
 * `waiting`, `countdown` or `preparing`.
 * - Queue arm while a manual arm is pending: rejected with `manualActive`; the
 *   manual arm stays untouched. It waits for all downloads, including the
 *   queue's, so the user's intent still covers the machine.
 * - Queue arm while a queue arm is pending: the newer one replaces the older.
 * - Manual enable while a queue arm is pending: the manual arm replaces it.
 * - Manual enable while a manual arm is pending: no-op; returns the state.
 * A replaced arm is cancelled first and announced through an `off` state that
 * carries its own action/origin/queueId; then the new arm starts. Once an
 * action is `requested`, `armForTasks` is rejected and `setEnabled(true)` is a
 * no-op. `setEnabled(false)` and `cancel()` cancel whichever arm is active.
 *
 * In `off` and `failed`, action/origin/queueId describe the most recent arm.
 */
export class CompletionShutdownController {
  private state: CompletionShutdownSnapshot
  private arm: Arm = { action: 'shutdown', origin: 'manual', queueId: null }
  private generation = 0
  private participants = new Set<string>()
  private historical: Set<string> | null = null
  private authorizing = false
  private timer: ReturnType<typeof setInterval> | null = null
  private lastTick = 0
  private lastMonotonicTick = 0
  private monotonicDeadline = 0
  private preparation: ShutdownPreparation | null = null
  private disposed = false
  private readonly actions: ActionDependencies

  constructor(private readonly deps: Dependencies) {
    this.actions = actionDependencies(deps)
    this.state = this.snapshot('off', null, null)
  }

  get supportedActions(): readonly CompletionAction[] {
    return [...this.actions.supportedActions]
  }

  getState(): CompletionShutdownSnapshot {
    return {
      ...this.state,
      supportedActions: [...this.state.supportedActions],
    }
  }

  async setEnabled(
    enabled: boolean,
    action: CompletionAction = 'shutdown'
  ): Promise<CompletionShutdownSnapshot> {
    if (this.disposed) return this.getState()
    if (!enabled) {
      this.cancel()
      return this.getState()
    }
    if (this.state.phase === 'requested') return this.getState()
    if (this.isPending()) {
      if (this.arm.origin === 'manual') return this.getState()
      this.cancel()
    }
    return this.begin({ action, origin: 'manual', queueId: null }, null)
  }

  /**
   * Arms `action` for exactly `taskIds`, replacing a pending queue arm.
   * Rejects with `CompletionArmRejectedError` (leaving state untouched) when
   * the action is unsupported, the request is empty, an action is already
   * requested, or a manual arm is pending (`manualActive`). Resolves with the state after authorization: `waiting` or
   * later on success, `failed` when authorization failed, `off` when the arm
   * was cancelled meanwhile (for example a listed task was removed).
   */
  async armForTasks(
    taskIds: readonly string[],
    action: CompletionAction,
    origin: { queueId: string }
  ): Promise<CompletionShutdownSnapshot> {
    if (this.disposed) throw new CompletionArmRejectedError('disposed')
    if (!this.actions.supportedActions.includes(action))
      throw new CompletionArmRejectedError('unsupported')
    const ids = new Set(taskIds.filter((id) => id.length > 0))
    if (ids.size === 0 || origin.queueId.length === 0)
      throw new CompletionArmRejectedError('invalid')
    if (this.state.phase === 'requested')
      throw new CompletionArmRejectedError('requested')
    if (this.isPending()) {
      if (this.arm.origin === 'manual')
        throw new CompletionArmRejectedError('manualActive')
      this.cancel()
    }
    return this.begin({ action, origin: 'queue', queueId: origin.queueId }, ids)
  }

  private isPending(): boolean {
    return this.authorizing || PENDING_PHASES.includes(this.state.phase)
  }

  cancel(): void {
    ++this.generation
    this.clearTimer()
    this.preparation?.release()
    this.preparation = null
    this.participants.clear()
    this.historical = null
    this.authorizing = false
    this.update('off')
  }

  /** Suspend, reconnect and new work always invalidate the old deadline. */
  interrupt(): void {
    if (this.state.phase !== 'countdown' && this.state.phase !== 'preparing')
      return
    ++this.generation
    this.preparation?.release()
    this.preparation = null
    this.update('waiting')
  }

  evaluate(): void {
    if (this.authorizing) {
      this.collectTasks()
      return
    }
    if (['waiting', 'countdown', 'preparing'].includes(this.state.phase))
      this.observeClock()
    if (this.state.phase === 'preparing') {
      if (!this.ready()) this.interrupt()
      return
    }
    if (this.state.phase !== 'waiting' && this.state.phase !== 'countdown')
      return
    if (!this.ready()) {
      if (this.state.phase === 'countdown') this.interrupt()
      return
    }
    if (this.state.phase === 'waiting') {
      this.monotonicDeadline = performance.now() + COUNTDOWN_MS
      this.update('countdown', Date.now() + COUNTDOWN_MS)
    } else if (
      this.state.deadline !== null &&
      performance.now() >= this.monotonicDeadline
    ) {
      void this.execute()
    }
  }

  private async begin(
    arm: Arm,
    taskIds: ReadonlySet<string> | null
  ): Promise<CompletionShutdownSnapshot> {
    const generation = ++this.generation
    this.arm = arm
    this.participants = new Set(taskIds ?? [])
    this.historical = null
    this.authorizing = true
    this.collectTasks()
    try {
      if (!this.actions.supportedActions.includes(arm.action))
        throw new Error(`The ${arm.action} action is unavailable on this host`)
      await this.deps.probe(arm.action)
    } catch (error) {
      if (generation === this.generation) {
        this.authorizing = false
        this.deps.onError(error)
        this.update('failed', null, 'unavailable')
      }
      return this.getState()
    }
    if (generation !== this.generation) return this.getState()
    this.authorizing = false
    this.update('waiting')
    this.lastTick = Date.now()
    this.lastMonotonicTick = performance.now()
    this.timer = setInterval(() => this.evaluate(), 1_000)
    this.evaluate()
    return this.getState()
  }

  private observeClock(): void {
    const wall = Date.now()
    const monotonic = performance.now()
    const elapsed = monotonic - this.lastMonotonicTick
    if (elapsed > 5_000 || Math.abs(wall - this.lastTick - elapsed) > 5_000)
      this.interrupt()
    this.lastTick = wall
    this.lastMonotonicTick = monotonic
  }

  /** Returns the tasks that gate readiness, or null when none can be judged yet. */
  private collectTasks(): DownloadTask[] | null {
    // Establish the history baseline only once startup/restore is ready.
    if (!this.deps.isReady()) return null
    const tasks = this.deps
      .getTasks()
      .filter((task) => task.status !== TaskStatus.Removed)
    if (this.arm.origin === 'queue') return this.collectArmedTasks(tasks)
    this.historical ??= new Set(
      tasks
        .filter((task) => task.status === TaskStatus.Completed)
        .map((task) => task.id)
    )
    const ids = new Set(tasks.map((task) => task.id))
    // Removing participating tasks cancels the plan; deleting is not completion.
    if ([...this.participants].some((id) => !ids.has(id))) {
      this.cancel()
      return null
    }
    let added = false
    for (const task of tasks) {
      if (
        (!this.historical.has(task.id) ||
          task.status !== TaskStatus.Completed) &&
        !this.participants.has(task.id)
      ) {
        this.participants.add(task.id)
        added = true
      }
    }
    if (added) this.interrupt()
    return tasks
  }

  /** Queue arms: no history baseline and no enrollment; only the armed ids count. */
  private collectArmedTasks(tasks: DownloadTask[]): DownloadTask[] | null {
    const byId = new Map(tasks.map((task) => [task.id, task]))
    const armed: DownloadTask[] = []
    for (const id of this.participants) {
      const task = byId.get(id)
      // Removing an armed task cancels the plan; deleting is not completion.
      if (!task) {
        this.cancel()
        return null
      }
      armed.push(task)
    }
    return armed
  }

  private ready(): boolean {
    const tasks = this.collectTasks()
    return (
      tasks !== null && this.participants.size > 0 && tasks.every(isFinished)
    )
  }

  private async execute(): Promise<void> {
    const generation = ++this.generation
    const arm = this.arm
    this.update('preparing')
    let timeout: ReturnType<typeof setTimeout> | undefined
    let preparation: ShutdownPreparation | undefined
    const current = () => generation === this.generation && !this.disposed
    try {
      preparation = this.deps.prepare()
      this.preparation = preparation
      const lease = preparation
      let saved = false
      await Promise.race([
        lease.drain().then(async () => {
          if (
            !current() ||
            lease.hasIncomingWork() ||
            !this.ready() ||
            !current()
          )
            return
          await this.deps.save({
            ...arm,
            taskIds: [...this.participants],
          })
          saved = true
        }),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error('Shutdown preparation timed out')),
            10_000
          )
        }),
      ])
      if (!current()) return
      this.observeClock()
      if (!current()) return
      if (!saved || lease.hasIncomingWork() || !this.ready() || !current()) {
        if (current()) this.update('waiting')
        return
      }
      // No await between the last check and invoking the fixed platform action.
      this.clearTimer()
      this.update('requested')
      if (!current()) return
      await this.actions.perform(arm.action)
      // The app keeps running after sleep, so the one-shot intent ends here
      // instead of holding `requested` and blocking every later arm.
      if (arm.action === 'sleep' && current()) {
        ++this.generation
        this.participants.clear()
        this.historical = null
        this.update('off')
      }
    } catch (error) {
      if (current()) {
        ++this.generation
        this.clearTimer()
        this.deps.onError(error)
        this.update('failed', null, 'failed')
      }
    } finally {
      if (timeout !== undefined) clearTimeout(timeout)
      preparation?.release()
      if (this.preparation === preparation) this.preparation = null
    }
  }

  private snapshot(
    phase: CompletionShutdownState['phase'],
    deadline: number | null,
    error: CompletionShutdownState['error']
  ): CompletionShutdownSnapshot {
    return {
      supported: this.actions.supportedActions.includes('shutdown'),
      phase,
      deadline,
      error,
      action: this.arm.action,
      origin: this.arm.origin,
      queueId: this.arm.queueId,
      supportedActions: [...this.actions.supportedActions],
    }
  }

  private update(
    phase: CompletionShutdownState['phase'],
    deadline: number | null = null,
    error: CompletionShutdownState['error'] = null
  ): void {
    this.state = this.snapshot(phase, deadline, error)
    this.deps.onState(this.getState())
  }

  private clearTimer(): void {
    if (this.timer !== null) clearInterval(this.timer)
    this.timer = null
  }

  dispose(): void {
    this.disposed = true
    this.cancel()
  }
}
