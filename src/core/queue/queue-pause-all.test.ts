import { EventBus } from '@core/events/event-bus'
import { MotrixDatabase } from '@core/session/motrix-database'
import { pauseAllTasks } from '@core/task/actions/pause-all-tasks'
import { pauseTask } from '@core/task/actions/pause-task'
import { resumeAllTasks } from '@core/task/actions/resume-all-tasks'
import { resumeTask } from '@core/task/actions/resume-task'
import type { TaskActionDeps } from '@core/task/actions/shared'
import { TaskManager } from '@core/task/task-manager'
import { Events } from '@shared/protocol/events'
import type { DownloadQueueConfigInput } from '@shared/schemas/download-queue'
import type { DownloadTask } from '@shared/types/task'
import { TaskStatus } from '@shared/types/task'
import { makeDownloadTask } from '@test-utils/task'
import { directTaskUpdatePublication } from '@test-utils/task-update'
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
import { createQueueBulkControl } from './queue-bulk-control'
import type { QueueTaskControls } from './queue-host-actions'
import { QueueRepository } from './queue-repository'
import { QUEUE_TICK_MS, QueueScheduler } from './queue-scheduler'
import { DownloadQueueService } from './queue-service'

const START = new Date(Date.UTC(2026, 9, 5, 12, 0))
const originalTimezone = process.env.TZ

let motrixDb: MotrixDatabase
let db: Database.Database
let repository: QueueRepository
let taskManager: TaskManager
let eventBus: EventBus
let service: DownloadQueueService
let scheduler: QueueScheduler
let adapter: {
  pauseTask: ReturnType<typeof vi.fn>
  resumeTask: ReturnType<typeof vi.fn>
  getTaskStatus: ReturnType<typeof vi.fn>
}
let requestPowerAction: Mock<() => Promise<void>>
/** Engine task ids the (fake) engine is downloading. */
let engineActive: Set<string>
/** The deps of the user's task commands: pause/resume mark user control. */
let userDeps: TaskActionDeps
let controls: QueueTaskControls
let nextQueue: number

function addTask(id: string, status = TaskStatus.Paused): void {
  db.prepare(
    `INSERT INTO tasks (motrix_id, name, task_type, created_at, updated_at)
     VALUES (?, ?, 'http', 1, 1)`
  ).run(id, id)
  taskManager.set(
    id,
    makeDownloadTask({ id, engineTaskId: `gid-${id}`, status })
  )
  if (status === TaskStatus.Downloading) engineActive.add(`gid-${id}`)
}

function status(id: string): TaskStatus | undefined {
  return taskManager.getById(id)?.status
}

function entryState(id: string): string | undefined {
  return service.getEntry(id)?.state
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

/** The shells' Pause all / Resume all deps: user deps plus queue control. */
function bulkDeps() {
  return {
    ...userDeps,
    queueBulkControl: createQueueBulkControl({ service, scheduler }),
  }
}

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0)
  await scheduler.evaluate()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(START)
  process.env.TZ = 'UTC'
  motrixDb = new MotrixDatabase(':memory:')
  motrixDb.init()
  db = motrixDb.database
  repository = new QueueRepository(db)
  taskManager = new TaskManager()
  eventBus = new EventBus()
  engineActive = new Set()
  nextQueue = 0
  requestPowerAction = vi.fn(async () => {})
  service = new DownloadQueueService({
    repository,
    eventBus,
    host: {
      capabilities: () => ({ powerActions: ['shutdown'], openPath: false }),
      resolveDirectory: async (dir) => dir,
      requestPowerAction,
    },
    getTasks: () => taskManager.getAll(),
  })
  adapter = {
    pauseTask: vi.fn(async (gid: string) => {
      engineActive.delete(gid)
    }),
    resumeTask: vi.fn(async (gid: string) => {
      engineActive.add(gid)
    }),
    getTaskStatus: vi.fn(async () => null),
  }
  const base = {
    taskManager,
    adapter: adapter as unknown as TaskActionDeps['adapter'],
    eventBus,
    log: {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    } as unknown as TaskActionDeps['log'],
  }
  // The scheduler's controls: the same actions without user-control hooks.
  const queueDeps: TaskActionDeps = {
    ...base,
    ...directTaskUpdatePublication(base),
  }
  userDeps = {
    ...queueDeps,
    onPauseRequested: (taskId) => service.noteUserControl(taskId, 'pause'),
    onResumeRequested: (taskId) => service.noteUserControl(taskId, 'resume'),
    isQueueHeld: (taskId) => service.isHeld(taskId),
  }
  controls = {
    start: (taskId) => resumeTask(taskId, queueDeps),
    hold: (taskId) => pauseTask(taskId, queueDeps),
    retry: async () => {},
  }
  scheduler = new QueueScheduler({
    service,
    controls,
    getTasks: () => taskManager.getAll(),
    eventBus,
    waitForReady: async () => {},
    isEngineReady: () => true,
  })
})

afterEach(() => {
  scheduler.dispose()
  service.dispose()
  motrixDb.close()
  vi.useRealTimers()
  if (originalTimezone === undefined) delete process.env.TZ
  else process.env.TZ = originalTimezone
})

/** A running max-1 queue with `a` downloading and `b`, `c` waiting. */
async function runningMaxOneQueue(
  config: Partial<DownloadQueueConfigInput> = {}
): Promise<string> {
  const id = makeQueue({ maxConcurrent: 1, ...config })
  for (const taskId of ['a', 'b', 'c']) {
    addTask(taskId)
    service.assign(taskId, { queueId: id, state: 'waiting' })
  }
  await scheduler.start()
  service.startQueue(id, 'user')
  await settle()
  expect(status('a')).toBe(TaskStatus.Downloading)
  expect(entryState('a')).toBe('released')
  expect(status('c')).toBe(TaskStatus.Paused)
  return id
}

describe('Pause all with download queues', () => {
  it('releases nothing after pausing a running max-1 queue', async () => {
    const id = await runningMaxOneQueue()
    addTask('loose', TaskStatus.Downloading)
    service.assign('loose', { state: 'manual' })

    await pauseAllTasks(bulkDeps())
    eventBus.emit(Events.TaskUpdated, taskManager.getAll())
    await settle()
    await vi.advanceTimersByTimeAsync(QUEUE_TICK_MS * 3)
    await settle()

    expect(service.getQueue(id)?.runtime.running).toBe(false)
    for (const taskId of ['a', 'b', 'c', 'loose']) {
      expect(status(taskId)).toBe(TaskStatus.Paused)
    }
    expect(engineActive.size).toBe(0)
    expect(adapter.resumeTask).toHaveBeenCalledTimes(1)
  })

  it('returns the queue’s running members to waiting in position order', async () => {
    const id = await runningMaxOneQueue()
    const positions = service.listEntries(id).map((entry) => entry.taskId)

    await pauseAllTasks(bulkDeps())
    await settle()

    expect(service.listEntries(id).map((entry) => entry.taskId)).toEqual(
      positions
    )
    expect(['a', 'b', 'c'].map(entryState)).toEqual([
      'waiting',
      'waiting',
      'waiting',
    ])
    expect(downloadingTasks()).toEqual([])
  })

  it('pauses user-controlled queue members as user pauses', async () => {
    const id = await runningMaxOneQueue({ maxConcurrent: 2 })
    // The user resumed `c` themselves: it runs outside the queue's control.
    await resumeTask('c', userDeps)
    expect(entryState('c')).toBe('manual')

    await pauseAllTasks(bulkDeps())
    await settle()

    expect(service.getQueue(id)?.runtime.running).toBe(false)
    expect(entryState('c')).toBe('manual')
    expect(status('c')).toBe(TaskStatus.Paused)
    expect(entryState('a')).toBe('waiting')
  })

  it('runs no completion or post-action when it stops a queue', async () => {
    const id = await runningMaxOneQueue({
      postActions: { openPath: null, power: 'shutdown' },
    })
    const completed = vi.fn()
    eventBus.on(Events.QueueCompleted, completed)

    await pauseAllTasks(bulkDeps())
    await settle()
    await vi.advanceTimersByTimeAsync(QUEUE_TICK_MS)

    expect(service.getQueue(id)?.runtime.running).toBe(false)
    expect(completed).not.toHaveBeenCalled()
    expect(requestPowerAction).not.toHaveBeenCalled()
  })

  it('pauses a start the scheduler issued before Pause all', async () => {
    const id = await runningMaxOneQueue()
    let finishStart: () => void = () => {}
    adapter.resumeTask.mockImplementationOnce(
      (gid: string) =>
        new Promise<void>((resolve) => {
          finishStart = () => {
            engineActive.add(gid)
            resolve()
          }
        })
    )
    // The user pauses `a`; the queue releases `b`, whose start is pending.
    await pauseTask('a', userDeps)
    const evaluation = scheduler.evaluate()
    await vi.advanceTimersByTimeAsync(0)
    expect(entryState('b')).toBe('released')
    expect(adapter.resumeTask).toHaveBeenLastCalledWith('gid-b')

    const pausing = pauseAllTasks(bulkDeps())
    finishStart()
    await evaluation
    const result = await pausing
    await settle()
    await vi.advanceTimersByTimeAsync(QUEUE_TICK_MS)
    await settle()

    expect(result.failed).toEqual([])
    expect(service.getQueue(id)?.runtime.running).toBe(false)
    expect(engineActive.size).toBe(0)
    for (const taskId of ['a', 'b', 'c']) {
      expect(status(taskId)).toBe(TaskStatus.Paused)
    }
    expect(['a', 'b', 'c'].map(entryState)).toEqual([
      'manual',
      'waiting',
      'waiting',
    ])
    expect(adapter.resumeTask).toHaveBeenCalledTimes(2)
  })
})

describe('Resume all after Pause all', () => {
  it('restarts exactly the queues Pause all stopped', async () => {
    const id = await runningMaxOneQueue()
    const idle = makeQueue({ maxConcurrent: 1 })
    addTask('idle-member')
    service.assign('idle-member', { queueId: idle, state: 'waiting' })
    addTask('loose', TaskStatus.Downloading)
    service.assign('loose', { state: 'manual' })

    await pauseAllTasks(bulkDeps())
    await settle()
    adapter.resumeTask.mockClear()

    await resumeAllTasks(bulkDeps())
    await settle()

    expect(service.getQueue(id)?.runtime).toMatchObject({
      running: true,
      startedBy: 'user',
    })
    expect(service.getQueue(idle)?.runtime.running).toBe(false)
    // The queue resumes its first member; the rest stay held in order.
    expect(status('a')).toBe(TaskStatus.Downloading)
    expect(['b', 'c'].map(entryState)).toEqual(['waiting', 'waiting'])
    expect(status('idle-member')).toBe(TaskStatus.Paused)
    expect(status('loose')).toBe(TaskStatus.Downloading)
    expect(adapter.resumeTask).toHaveBeenCalledTimes(2)
  })

  it('restarts a member whose start was never observed at once', async () => {
    const id = makeQueue({ maxConcurrent: 1 })
    addTask('a')
    addTask('b')
    service.assign('a', { queueId: id, state: 'waiting' })
    service.assign('b', { queueId: id, state: 'waiting' })
    // The engine accepts `a`'s start, but its new status is never observed.
    const start = vi.fn(async () => {})
    controls.start = start
    await scheduler.start()
    service.startQueue(id, 'user')
    await settle()
    expect(start.mock.calls).toEqual([['a']])
    expect(status('a')).toBe(TaskStatus.Paused)

    await pauseAllTasks(bulkDeps())
    await settle()
    expect(entryState('a')).toBe('waiting')
    await resumeAllTasks(bulkDeps())
    await settle()

    // Not counted as still starting: the restarted queue releases it again.
    expect(start.mock.calls).toEqual([['a'], ['a']])
    expect(entryState('b')).toBe('waiting')
  })

  it('forgets a queue the user started or stopped in between', async () => {
    const id = await runningMaxOneQueue()
    await pauseAllTasks(bulkDeps())
    await settle()

    service.startQueue(id, 'user')
    service.stopQueue(id)
    await settle()
    await resumeAllTasks(bulkDeps())
    await settle()

    expect(service.getQueue(id)?.runtime.running).toBe(false)
    expect(['a', 'b', 'c'].map(status)).toEqual([
      TaskStatus.Paused,
      TaskStatus.Paused,
      TaskStatus.Paused,
    ])
  })

  it('does not restart a queue with no work left', async () => {
    const id = await runningMaxOneQueue()
    await pauseAllTasks(bulkDeps())
    await settle()
    for (const taskId of ['a', 'b', 'c']) {
      taskManager.set(taskId, {
        ...taskManager.getById(taskId)!,
        status: TaskStatus.Completed,
      })
    }

    await resumeAllTasks(bulkDeps())
    await settle()

    expect(service.getQueue(id)?.runtime.running).toBe(false)
  })

  it('does not restart a deleted queue', async () => {
    const id = await runningMaxOneQueue()
    await pauseAllTasks(bulkDeps())
    await settle()
    expect(service.deleteQueue(id)).toEqual({ ok: true, value: undefined })

    await resumeAllTasks(bulkDeps())
    await settle()

    expect(service.getQueue(id)).toBeNull()
    // The members moved to Main, still held; Resume all leaves them held.
    expect(['a', 'b', 'c'].map(status)).toEqual([
      TaskStatus.Paused,
      TaskStatus.Paused,
      TaskStatus.Paused,
    ])
  })
})

describe('Pause all and queue schedules', () => {
  it('still starts a queue at its next scheduled start', async () => {
    const id = await runningMaxOneQueue({
      schedule: {
        mode: 'daily',
        days: [0, 1, 2, 3, 4, 5, 6],
        startTime: '13:00',
        stopTime: null,
      },
    })
    await pauseAllTasks(bulkDeps())
    await settle()
    expect(status('a')).toBe(TaskStatus.Paused)

    await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
    await settle()

    expect(service.getQueue(id)?.runtime).toMatchObject({
      running: true,
      startedBy: 'schedule',
    })
    expect(status('a')).toBe(TaskStatus.Downloading)
    expect(['b', 'c'].map(status)).toEqual([
      TaskStatus.Paused,
      TaskStatus.Paused,
    ])
  })
})

describe('Pausing one task', () => {
  it('still lets the queue release the next waiting task', async () => {
    const id = await runningMaxOneQueue()

    await pauseTask('a', userDeps)
    await settle()

    expect(service.getQueue(id)?.runtime.running).toBe(true)
    expect(entryState('a')).toBe('manual')
    expect(status('a')).toBe(TaskStatus.Paused)
    expect(status('b')).toBe(TaskStatus.Downloading)
    expect(entryState('b')).toBe('released')
  })
})

function downloadingTasks(): string[] {
  return taskManager
    .getAll()
    .filter((task: DownloadTask) => task.status === TaskStatus.Downloading)
    .map((task) => task.id)
}
