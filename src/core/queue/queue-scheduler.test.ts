import { AsyncLocalStorage } from 'node:async_hooks'
import { EventBus } from '@core/events/event-bus'
import { MotrixDatabase } from '@core/session/motrix-database'
import { Events } from '@shared/protocol/events'
import {
  DEFAULT_QUEUE_RUNTIME,
  type DownloadQueueConfigInput,
  type QueueSchedule,
} from '@shared/schemas/download-queue'
import { EngineState } from '@shared/types/engine'
import type { DownloadTask } from '@shared/types/task'
import { TaskStatus } from '@shared/types/task'
import { makeDownloadTask } from '@test-utils/task'
import type Database from 'better-sqlite3'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest'
import type { QueueTaskControls } from './queue-host-actions'
import { QueueRepository } from './queue-repository'
import {
  PENDING_START_TIMEOUT_MS,
  QUEUE_TICK_MS,
  QueueScheduler,
  START_FAILURE_BACKOFF_MS,
} from './queue-scheduler'
import { DownloadQueueService } from './queue-service'

const START = new Date(Date.UTC(2026, 9, 5, 12, 0))
const originalTimezone = process.env.TZ

let motrixDb: MotrixDatabase
let db: Database.Database
let repository: QueueRepository
let tasks: Map<string, DownloadTask>
let eventBus: EventBus
let emitted: Array<[string, unknown]>
let service: DownloadQueueService
let controls: QueueTaskControls & {
  start: ReturnType<typeof vi.fn>
  hold: ReturnType<typeof vi.fn>
  retry: ReturnType<typeof vi.fn>
}
let setTaskSpeedLimit: Mock<
  (engineTaskId: string, limit: { download: number }) => Promise<void>
>
let engineReady: boolean
let scheduler: QueueScheduler | null
let nextQueue: number

function setStatus(taskId: string, status: TaskStatus): void {
  const task = tasks.get(taskId)
  if (task) tasks.set(taskId, { ...task, status })
}

function addTask(
  id: string,
  status = TaskStatus.Paused,
  patch: Partial<DownloadTask> = {}
): void {
  db.prepare(
    `INSERT INTO tasks (motrix_id, name, task_type, created_at, updated_at)
     VALUES (?, ?, 'http', 1, 1)`
  ).run(id, id)
  tasks.set(
    id,
    makeDownloadTask({ id, engineTaskId: `gid-${id}`, status, ...patch })
  )
}

function makeQueue(config: Partial<DownloadQueueConfigInput> = {}): string {
  return repository.insertQueue({
    id: `q${++nextQueue}`,
    config: {
      ...service.getQueue('main')!.config,
      name: `Q${nextQueue}`,
      ...config,
    },
    now: 0,
  }).id
}

function makeScheduler(): QueueScheduler {
  scheduler = new QueueScheduler({
    service,
    controls,
    adapterLimits: { setTaskSpeedLimit },
    getTasks: () => [...tasks.values()],
    eventBus,
    waitForReady: async () => {},
    isEngineReady: () => engineReady,
  })
  return scheduler
}

/** Publishes a task update and waits for the resulting evaluation. */
async function taskUpdated(): Promise<void> {
  eventBus.emit(Events.TaskUpdated, [])
  await scheduler?.evaluate()
}

function completedEvents(): unknown[] {
  return emitted
    .filter(([channel]) => channel === Events.QueueCompleted)
    .map(([, payload]) => payload)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(START)
  process.env.TZ = 'UTC'
  motrixDb = new MotrixDatabase(':memory:')
  motrixDb.init()
  db = motrixDb.database
  repository = new QueueRepository(db)
  tasks = new Map()
  emitted = []
  eventBus = new EventBus()
  const emit = eventBus.emit.bind(eventBus)
  service = new DownloadQueueService({
    repository,
    eventBus: {
      emit: (channel, ...args) => {
        emitted.push([channel, args[0]])
        emit(channel, ...args)
      },
    },
    host: {
      capabilities: () => ({ powerActions: ['shutdown'], openPath: false }),
      resolveDirectory: async (dir) => dir,
      requestPowerAction: vi.fn(async () => {}),
    },
    getTasks: () => [...tasks.values()],
  })
  controls = {
    start: vi.fn(async (taskId: string) =>
      setStatus(taskId, TaskStatus.Downloading)
    ),
    hold: vi.fn(async (taskId: string) => setStatus(taskId, TaskStatus.Paused)),
    retry: vi.fn(async (taskId: string) =>
      setStatus(taskId, TaskStatus.Downloading)
    ),
  }
  setTaskSpeedLimit = vi.fn(async () => {})
  engineReady = true
  scheduler = null
  nextQueue = 0
})

afterEach(() => {
  scheduler?.dispose()
  service.dispose()
  motrixDb.close()
  vi.useRealTimers()
  if (originalTimezone === undefined) delete process.env.TZ
  else process.env.TZ = originalTimezone
})

describe('QueueScheduler run processing', () => {
  it('stops a resumed queue with no work left silently', async () => {
    const id = makeQueue({
      postActions: { openPath: null, power: 'shutdown' },
    })
    addTask('done', TaskStatus.Completed)
    addTask('manual', TaskStatus.Paused)
    service.assign('done', { queueId: id, state: 'manual' })
    service.assign('manual', { queueId: id, state: 'manual' })
    service.setEntryStates(['done'], 'released')
    repository.updateQueueRuntime(
      id,
      {
        running: true,
        startedBy: 'schedule',
        scheduledStopAt: Date.UTC(2026, 9, 5, 18),
        lastScheduleKey: null,
      },
      0
    )

    await makeScheduler().start()
    await vi.advanceTimersByTimeAsync(QUEUE_TICK_MS)

    expect(service.getQueue(id)?.runtime).toMatchObject({
      running: false,
      startedBy: null,
      scheduledStopAt: null,
    })
    expect(completedEvents()).toEqual([])
    expect(controls.start).not.toHaveBeenCalled()
  })

  it('keeps a resumed queue with held work running', async () => {
    const id = makeQueue({ retries: 1 })
    addTask('failed', TaskStatus.Error)
    service.assign('failed', { queueId: id, state: 'waiting' })
    repository.updateQueueRuntime(
      id,
      { ...DEFAULT_QUEUE_RUNTIME, running: true, startedBy: 'user' },
      0
    )

    await makeScheduler().start()

    expect(service.getQueue(id)?.runtime.running).toBe(true)
    expect(controls.retry).toHaveBeenCalledWith('failed')
  })

  it('evaluates outside the async context of the task update that signalled it', async () => {
    const id = makeQueue({ maxConcurrent: 1 })
    addTask('a')
    addTask('b')
    service.assign('a', { queueId: id, state: 'waiting' })
    service.assign('b', { queueId: id, state: 'waiting' })
    const mutation = new AsyncLocalStorage<string>()
    const contexts: Array<string | undefined> = []
    controls.start.mockImplementation(async (taskId: string) => {
      contexts.push(mutation.getStore())
      setStatus(taskId, TaskStatus.Downloading)
    })
    const running = makeScheduler()
    await running.start()
    service.startQueue(id, 'user')
    await running.evaluate()
    setStatus('a', TaskStatus.Completed)

    // A coalesced task publish raised from inside a per-task mutation.
    await mutation.run('mutation-of-a', async () => {
      eventBus.emit(Events.TaskUpdated, [])
      await running.evaluate()
    })

    expect(controls.start.mock.calls).toEqual([['a'], ['b']])
    expect(contexts).toEqual([undefined, undefined])
  })

  it('plans nothing while an exclusive operation runs, then evaluates once', async () => {
    const id = makeQueue({ maxConcurrent: 1 })
    addTask('a')
    addTask('b')
    service.assign('a', { queueId: id, state: 'waiting' })
    service.assign('b', { queueId: id, state: 'waiting' })
    const running = makeScheduler()
    await running.start()

    const order: string[] = []
    const first = running.runExclusive(async () => {
      service.startQueue(id, 'user')
      eventBus.emit(Events.TaskUpdated, [])
      await vi.advanceTimersByTimeAsync(QUEUE_TICK_MS)
      await running.evaluate()
      order.push('first')
    })
    const second = running.runExclusive(async () => {
      order.push('second')
      return 'done'
    })
    expect(controls.start).not.toHaveBeenCalled()

    await first
    expect(await second).toBe('done')
    await running.evaluate()

    expect(order).toEqual(['first', 'second'])
    expect(controls.start.mock.calls).toEqual([['a']])
  })

  it('holds a task outside a plan and forgets its pending start', async () => {
    const id = makeQueue({ maxConcurrent: 1 })
    addTask('a')
    service.assign('a', { queueId: id, state: 'waiting' })
    // The start is accepted, but its status is not observed yet.
    controls.start.mockImplementation(async () => {})
    const running = makeScheduler()
    await running.start()
    service.startQueue(id, 'user')
    await running.evaluate()
    expect(controls.start).toHaveBeenCalledTimes(1)

    service.setEntryStates(['a'], 'waiting')
    await running.holdTask('a')
    await running.evaluate()

    expect(controls.hold).toHaveBeenCalledWith('a')
    // No longer counted as a pending start: the slot is free again.
    expect(controls.start).toHaveBeenCalledTimes(2)
  })

  it('resumes a queue persisted as running after a restart', async () => {
    const id = makeQueue({ maxConcurrent: 1 })
    addTask('a')
    addTask('b')
    service.assign('a', { queueId: id, state: 'waiting' })
    service.assign('b', { queueId: id, state: 'waiting' })
    repository.updateQueueRuntime(
      id,
      { ...DEFAULT_QUEUE_RUNTIME, running: true, startedBy: 'user' },
      0
    )

    await makeScheduler().start()

    expect(controls.start.mock.calls).toEqual([['a']])
    expect(service.getEntry('a')?.state).toBe('released')
    expect(service.getEntry('b')?.state).toBe('waiting')
  })

  it('releases one task per free slot and completes the run once', async () => {
    const id = makeQueue({
      maxConcurrent: 1,
      postActions: { openPath: null, power: 'shutdown' },
    })
    addTask('a')
    addTask('b')
    addTask('manual', TaskStatus.Downloading)
    service.assign('a', { queueId: id, state: 'waiting' })
    service.assign('b', { queueId: id, state: 'waiting' })
    service.assign('manual', { queueId: id, state: 'manual' })
    await makeScheduler().start()
    expect(controls.start).not.toHaveBeenCalled()

    // The manual task occupies the only slot until it finishes.
    service.startQueue(id, 'user')
    await scheduler?.evaluate()
    expect(controls.start).not.toHaveBeenCalled()

    setStatus('manual', TaskStatus.Completed)
    await taskUpdated()
    expect(controls.start.mock.calls).toEqual([['a']])

    setStatus('a', TaskStatus.Completed)
    await taskUpdated()
    expect(controls.start.mock.calls).toEqual([['a'], ['b']])
    expect(completedEvents()).toEqual([])

    setStatus('b', TaskStatus.Completed)
    await taskUpdated()
    await taskUpdated()
    expect(completedEvents()).toEqual([{ queueId: id, name: 'Q1' }])
    expect(service.getQueue(id)?.runtime.running).toBe(false)
  })

  it('retries a failed task up to the retry count, then completes', async () => {
    const id = makeQueue({ retries: 1 })
    addTask('a')
    service.assign('a', { queueId: id, state: 'waiting' })
    await makeScheduler().start()
    service.startQueue(id, 'user')
    await scheduler?.evaluate()
    expect(controls.start).toHaveBeenCalledOnce()

    setStatus('a', TaskStatus.Error)
    await taskUpdated()
    expect(controls.retry).toHaveBeenCalledOnce()
    expect(service.getEntry('a')?.attempts).toBe(1)

    setStatus('a', TaskStatus.Error)
    await taskUpdated()
    expect(controls.retry).toHaveBeenCalledOnce()
    expect(completedEvents()).toHaveLength(1)
  })

  it('holds only released tasks when the queue stops', async () => {
    const id = makeQueue({ maxConcurrent: 2 })
    addTask('released')
    addTask('manual', TaskStatus.Downloading)
    service.assign('released', { queueId: id, state: 'waiting' })
    service.assign('manual', { queueId: id, state: 'manual' })
    await makeScheduler().start()
    service.startQueue(id, 'user')
    await scheduler?.evaluate()
    expect(controls.start.mock.calls).toEqual([['released']])

    service.stopQueue(id)
    await scheduler?.evaluate()
    expect(controls.hold.mock.calls).toEqual([['released']])
    expect(service.getEntry('released')?.state).toBe('waiting')
    expect(service.getEntry('manual')?.state).toBe('manual')
    expect(tasks.get('manual')?.status).toBe(TaskStatus.Downloading)
  })

  it('does not start a task twice before its start is observed', async () => {
    controls.start.mockImplementation(async () => {})
    const id = makeQueue({ maxConcurrent: 2 })
    addTask('a')
    service.assign('a', { queueId: id, state: 'waiting' })
    await makeScheduler().start()
    service.startQueue(id, 'user')
    await scheduler?.evaluate()
    await taskUpdated()
    await taskUpdated()
    expect(controls.start).toHaveBeenCalledOnce()

    // The start never took effect: the task is held again and retried
    // after the back-off.
    await vi.advanceTimersByTimeAsync(PENDING_START_TIMEOUT_MS)
    await taskUpdated()
    expect(service.getEntry('a')?.state).toBe('waiting')
    expect(controls.start).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(START_FAILURE_BACKOFF_MS)
    expect(controls.start).toHaveBeenCalledTimes(2)
  })

  it('frees the slot of a task that fails before it is observed running', async () => {
    // A dead link fails between two engine polls: the task goes straight from
    // Paused to Error and is never seen Downloading.
    controls.start.mockImplementation(async (taskId: string) =>
      setStatus(
        taskId,
        taskId === 'bad' ? TaskStatus.Error : TaskStatus.Downloading
      )
    )
    const id = makeQueue({ maxConcurrent: 1, retries: 0 })
    addTask('bad')
    addTask('good')
    service.assign('bad', { queueId: id, state: 'waiting' })
    service.assign('good', { queueId: id, state: 'waiting' })
    await makeScheduler().start()
    service.startQueue(id, 'user')
    await scheduler?.evaluate()
    await vi.advanceTimersByTimeAsync(1_000)
    await taskUpdated()

    // Well inside PENDING_START_TIMEOUT_MS: the failure is already a final
    // answer, so the next task must not wait for the pending-start timeout.
    expect(controls.start.mock.calls).toEqual([['bad'], ['good']])
    expect(service.getEntry('good')?.state).toBe('released')
  })

  it('retries a task that failed before it was observed running without backing off', async () => {
    controls.start.mockImplementation(async (taskId: string) =>
      setStatus(taskId, TaskStatus.Error)
    )
    const id = makeQueue({ maxConcurrent: 1, retries: 1 })
    addTask('bad')
    service.assign('bad', { queueId: id, state: 'waiting' })
    await makeScheduler().start()
    service.startQueue(id, 'user')
    await scheduler?.evaluate()
    expect(controls.start).toHaveBeenCalledOnce()

    await vi.advanceTimersByTimeAsync(1_000)
    await taskUpdated()
    expect(controls.retry).toHaveBeenCalledOnce()
    expect(service.getEntry('bad')?.attempts).toBe(1)
  })

  it('holds a task whose start fails and backs off', async () => {
    controls.start.mockRejectedValueOnce(new Error('engine said no'))
    const id = makeQueue()
    addTask('a')
    service.assign('a', { queueId: id, state: 'waiting' })
    await makeScheduler().start()
    service.startQueue(id, 'user')
    await scheduler?.evaluate()
    expect(service.getEntry('a')?.state).toBe('waiting')
    await taskUpdated()
    expect(controls.start).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(START_FAILURE_BACKOFF_MS)
    expect(controls.start).toHaveBeenCalledTimes(2)
  })

  it('skips evaluation until the engine is ready', async () => {
    engineReady = false
    const id = makeQueue()
    addTask('a')
    service.assign('a', { queueId: id, state: 'waiting' })
    service.startQueue(id, 'user')
    await makeScheduler().start()
    expect(controls.start).not.toHaveBeenCalled()

    engineReady = true
    eventBus.emit(Events.EngineStateChanged, EngineState.Ready)
    await scheduler?.evaluate()
    expect(controls.start).toHaveBeenCalledWith('a')
  })

  it('does nothing before startup work finished', async () => {
    let ready: () => void = () => {}
    const id = makeQueue()
    addTask('a')
    service.assign('a', { queueId: id, state: 'waiting' })
    service.startQueue(id, 'user')
    scheduler = new QueueScheduler({
      service,
      controls,
      getTasks: () => [...tasks.values()],
      eventBus,
      waitForReady: () =>
        new Promise<void>((resolve) => {
          ready = resolve
        }),
      isEngineReady: () => true,
    })
    const starting = scheduler.start()
    await scheduler.evaluate()
    scheduler.wake()
    expect(controls.start).not.toHaveBeenCalled()
    ready()
    await starting
    expect(controls.start).toHaveBeenCalledWith('a')
  })

  it('starts startOnAppStartup queues and backfills membership', async () => {
    const id = makeQueue({ startOnAppStartup: true })
    addTask('orphan')
    await makeScheduler().start()
    expect(service.getEntry('orphan')).toMatchObject({
      queueId: 'main',
      state: 'manual',
    })
    expect(service.getQueue(id)?.runtime).toMatchObject({
      running: true,
      startedBy: 'startup',
    })
  })
})

describe('QueueScheduler schedules', () => {
  const window = (
    startTime: string,
    stopTime: string | null
  ): QueueSchedule => ({
    mode: 'daily',
    days: [0, 1, 2, 3, 4, 5, 6],
    startTime,
    stopTime,
  })

  it('starts and stops a queue on its timer', async () => {
    const id = makeQueue({ schedule: window('12:01', '12:03') })
    addTask('a')
    service.assign('a', { queueId: id, state: 'waiting' })
    await makeScheduler().start()
    expect(controls.start).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(60_000)
    expect(service.getQueue(id)?.runtime).toMatchObject({
      running: true,
      startedBy: 'schedule',
      scheduledStopAt: Date.UTC(2026, 9, 5, 12, 3),
    })
    expect(controls.start).toHaveBeenCalledWith('a')

    await vi.advanceTimersByTimeAsync(120_000)
    expect(service.getQueue(id)?.runtime.running).toBe(false)
    expect(controls.hold).toHaveBeenCalledWith('a')
  })

  it('fires a start missed while closed when the window is still open', async () => {
    const id = makeQueue({ schedule: window('09:00', '17:00') })
    await makeScheduler().start()
    expect(service.getQueue(id)?.runtime).toMatchObject({
      running: true,
      startedBy: 'schedule',
      lastScheduleKey: 'daily:2026-10-05T09:00',
    })
  })

  it('re-arms after a wall-clock jump within one tick', async () => {
    const id = makeQueue({ schedule: window('15:00', null) })
    await makeScheduler().start()
    expect(service.getQueue(id)?.runtime.running).toBe(false)

    // The wall clock jumps three hours without the timer elapsing.
    vi.setSystemTime(Date.UTC(2026, 9, 5, 15, 0, 30))
    await vi.advanceTimersByTimeAsync(QUEUE_TICK_MS)
    expect(service.getQueue(id)?.runtime.running).toBe(true)
  })

  it('evaluates at once on wake after system resume', async () => {
    const id = makeQueue({ schedule: window('15:00', null) })
    await makeScheduler().start()
    vi.setSystemTime(Date.UTC(2026, 9, 5, 15, 5))
    scheduler?.wake()
    await scheduler?.evaluate()
    expect(service.getQueue(id)?.runtime.running).toBe(true)
  })
})

describe('QueueScheduler speed limits', () => {
  it('splits the queue limit and clears it when the queue stops', async () => {
    const id = makeQueue({ maxConcurrent: 2, speedLimit: 200_000 })
    addTask('a')
    addTask('b', TaskStatus.Paused, { dlLimit: 50_000 })
    service.assign('a', { queueId: id, state: 'waiting' })
    service.assign('b', { queueId: id, state: 'waiting' })
    await makeScheduler().start()
    service.startQueue(id, 'user')
    await scheduler?.evaluate()
    await taskUpdated()
    expect(setTaskSpeedLimit.mock.calls).toEqual([
      ['gid-a', { download: 100_000 }],
      ['gid-b', { download: 50_000 }],
    ])

    // A re-added task gets a new engine handle and is limited again.
    const a = tasks.get('a') as DownloadTask
    tasks.set('a', { ...a, engineTaskId: 'gid-a2' })
    await taskUpdated()
    expect(setTaskSpeedLimit).toHaveBeenLastCalledWith('gid-a2', {
      download: 100_000,
    })

    setTaskSpeedLimit.mockClear()
    service.stopQueue(id)
    await scheduler?.evaluate()
    expect(setTaskSpeedLimit.mock.calls).toEqual(
      expect.arrayContaining([
        ['gid-a2', { download: 0 }],
        ['gid-b', { download: 50_000 }],
      ])
    )
  })
})
