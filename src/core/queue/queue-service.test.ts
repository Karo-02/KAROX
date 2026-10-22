import { MotrixDatabase } from '@core/session/motrix-database'
import { type EventChannel, Events } from '@shared/protocol/events'
import {
  DEFAULT_QUEUE_CONFIG,
  MAIN_QUEUE_ID,
  MAX_QUEUES,
  type QueueHostCapabilities,
} from '@shared/schemas/download-queue'
import type { DownloadTask } from '@shared/types/task'
import { TaskKind, TaskStatus } from '@shared/types/task'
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
import type { QueueHostActions } from './queue-host-actions'
import { QueueRepository } from './queue-repository'
import {
  DownloadQueueService,
  QUEUES_CHANGED_COALESCE_MS,
} from './queue-service'

let motrixDb: MotrixDatabase
let db: Database.Database
let tasks: Map<string, DownloadTask>
let emit: Mock<(channel: EventChannel, ...args: unknown[]) => void>
let capabilities: QueueHostCapabilities
let host: QueueHostActions & {
  resolveDirectory: ReturnType<typeof vi.fn>
  openPath: ReturnType<typeof vi.fn>
  requestPowerAction: ReturnType<typeof vi.fn>
}
let service: DownloadQueueService
let now: number
let nextId: number
const originalTimezone = process.env.TZ

function insertTask(
  id: string,
  status = TaskStatus.Paused,
  patch: Partial<DownloadTask> = {}
): DownloadTask {
  db.prepare(
    `INSERT INTO tasks (motrix_id, name, task_type, created_at, updated_at)
     VALUES (?, ?, 'http', 1, 1)`
  ).run(id, id)
  const task = makeDownloadTask({
    id,
    engineTaskId: `gid-${id}`,
    status,
    ...patch,
  })
  tasks.set(id, task)
  return task
}

async function createQueue(name: string, patch: object = {}): Promise<string> {
  const result = await service.createQueue({ name, ...patch })
  if (!result.ok) throw new Error(result.code)
  return result.value.id
}

beforeEach(() => {
  vi.useFakeTimers()
  process.env.TZ = 'UTC'
  motrixDb = new MotrixDatabase(':memory:')
  motrixDb.init()
  db = motrixDb.database
  tasks = new Map()
  emit = vi.fn()
  capabilities = { powerActions: ['shutdown', 'quit'], openPath: true }
  host = {
    capabilities: () => capabilities,
    resolveDirectory: vi.fn(async (dir: string) => `${dir}/canonical`),
    openPath: vi.fn(async () => {}),
    requestPowerAction: vi.fn(async () => {}),
  }
  now = Date.UTC(2026, 9, 5, 12)
  nextId = 0
  service = new DownloadQueueService({
    repository: new QueueRepository(db),
    eventBus: { emit },
    host,
    getTasks: () => [...tasks.values()],
    now: () => now,
    createQueueId: () => `queue-${++nextId}`,
  })
})

afterEach(() => {
  service.dispose()
  motrixDb.close()
  vi.useRealTimers()
  if (originalTimezone === undefined) delete process.env.TZ
  else process.env.TZ = originalTimezone
})

describe('DownloadQueueService definitions', () => {
  it('creates queues and rejects duplicate names case-insensitively', async () => {
    const result = await service.createQueue({ name: '  Night ' })
    expect(result).toMatchObject({
      ok: true,
      value: { id: 'queue-1', config: { name: 'Night' } },
    })
    expect(await service.createQueue({ name: 'night' })).toEqual({
      ok: false,
      code: 'nameTaken',
    })
  })

  it('reserves the Main queue’s label in every locale', async () => {
    for (const name of [
      'Main queue',
      '  main QUEUE ',
      'Ｍａｉｎ　ｑｕｅｕｅ',
      'صف اصلی',
      'Hauptwarteschlange',
      '主队列',
      'メインキュー',
    ]) {
      expect(await service.createQueue({ name })).toEqual({
        ok: false,
        code: 'nameReserved',
      })
    }
    expect(service.listQueues().map((queue) => queue.id)).toEqual([
      MAIN_QUEUE_ID,
    ])
    await expect(createQueue('Main queue 2')).resolves.toBe('queue-1')
  })

  it('rejects renaming a queue to the Main queue’s label', async () => {
    const id = await createQueue('Night')
    for (const name of ['main queue', 'Cola principal', 'Основная очередь']) {
      expect(
        await service.updateQueue({ queueId: id, patch: { name } })
      ).toEqual({ ok: false, code: 'nameReserved' })
    }
    expect(service.getQueue(id)?.config.name).toBe('Night')
  })

  it('enforces the queue limit', async () => {
    for (let index = 1; index < MAX_QUEUES; index++) {
      await createQueue(`Q${index}`)
    }
    expect(await service.createQueue({ name: 'one too many' })).toEqual({
      ok: false,
      code: 'limitReached',
    })
  })

  it('canonicalizes the default directory or reports it invalid', async () => {
    const id = await createQueue('Dir', { defaultSaveDir: '/downloads' })
    expect(service.getQueue(id)?.config.defaultSaveDir).toBe(
      '/downloads/canonical'
    )
    host.resolveDirectory.mockRejectedValueOnce(new Error('ENOENT'))
    expect(
      await service.updateQueue({
        queueId: id,
        patch: { defaultSaveDir: '/missing' },
      })
    ).toEqual({ ok: false, code: 'invalidDirectory' })
  })

  it('rejects post-actions the host cannot perform', async () => {
    capabilities = { powerActions: [], openPath: false }
    expect(
      await service.createQueue({
        name: 'Power',
        postActions: { openPath: null, power: 'shutdown' },
      })
    ).toEqual({ ok: false, code: 'unsupportedAction' })
    expect(
      await service.createQueue({
        name: 'Open',
        postActions: { openPath: '/x', power: 'none' },
      })
    ).toEqual({ ok: false, code: 'unsupportedAction' })
  })

  it('protects the builtin Main queue', async () => {
    expect(
      await service.updateQueue({
        queueId: MAIN_QUEUE_ID,
        patch: { name: 'Renamed' },
      })
    ).toEqual({ ok: false, code: 'builtinImmutable' })
    expect(service.deleteQueue(MAIN_QUEUE_ID)).toEqual({
      ok: false,
      code: 'builtinImmutable',
    })
    expect(
      await service.updateQueue({
        queueId: MAIN_QUEUE_ID,
        patch: { maxConcurrent: 5 },
      })
    ).toEqual({ ok: true, value: undefined })
  })

  it('reports unknown queues and invalid merged configurations', async () => {
    expect(
      await service.updateQueue({ queueId: 'nope', patch: { retries: 1 } })
    ).toEqual({ ok: false, code: 'notFound' })
    expect(service.deleteQueue('nope')).toEqual({
      ok: false,
      code: 'notFound',
    })
    expect(
      await service.updateQueue({
        queueId: MAIN_QUEUE_ID,
        patch: { maxConcurrent: 0 },
      })
    ).toEqual({ ok: false, code: 'invalid' })
  })

  it('moves members to Main when deleting a queue', async () => {
    const id = await createQueue('Temp')
    insertTask('a')
    service.assign('a', { queueId: id, state: 'waiting' })
    expect(service.deleteQueue(id)).toEqual({ ok: true, value: undefined })
    expect(service.getEntry('a')).toMatchObject({
      queueId: MAIN_QUEUE_ID,
      state: 'waiting',
    })
  })
})

describe('DownloadQueueService membership', () => {
  it('admits new tasks, falling back to Main for an unknown queue', async () => {
    const id = await createQueue('Night')
    insertTask('a')
    insertTask('b')
    service.assign('a', {
      queueId: id,
      state: 'waiting',
      description: 'tonight',
    })
    service.assign('b', { queueId: 'deleted', state: 'manual' })
    expect(service.getEntry('a')).toMatchObject({
      queueId: id,
      state: 'waiting',
    })
    expect(service.getTaskDescription('a')).toBe('tonight')
    expect(service.getEntry('b')).toMatchObject({
      queueId: MAIN_QUEUE_ID,
      state: 'manual',
    })
  })

  it('tracks held tasks and user control', () => {
    insertTask('a')
    service.assign('a', { state: 'waiting' })
    expect(service.isHeld('a')).toBe(true)
    service.noteUserControl('a', 'resume')
    expect(service.isHeld('a')).toBe(false)
    expect(service.getEntry('a')?.state).toBe('manual')
  })

  it('assigns with hold only for paused holdable tasks', async () => {
    const id = await createQueue('Night')
    insertTask('paused')
    insertTask('active', TaskStatus.Downloading)
    insertTask('media', TaskStatus.Paused, {
      kind: TaskKind.Hls,
      engineTaskId: '',
    })
    for (const taskId of ['paused', 'active', 'media']) {
      service.assign(taskId, { state: 'manual' })
    }
    expect(
      service.assignTasks(['paused', 'active', 'media'], id, { hold: true })
    ).toEqual({ ok: true, value: undefined })
    expect(
      service.listEntries(id).map((entry) => [entry.taskId, entry.state])
    ).toEqual([
      ['paused', 'waiting'],
      ['active', 'manual'],
      ['media', 'manual'],
    ])
    expect(service.assignTasks(['paused'], 'missing')).toEqual({
      ok: false,
      code: 'notFound',
    })
    expect(service.assignTasks(['no-such-task'], id)).toEqual({
      ok: false,
      code: 'notFound',
    })
  })

  it('removes tasks to Main but not from Main', async () => {
    const id = await createQueue('Night')
    insertTask('a')
    insertTask('b')
    service.assign('a', { queueId: id, state: 'manual' })
    service.assign('b', { state: 'manual' })
    expect(service.removeTasksFromQueue(['b'])).toEqual({
      ok: false,
      code: 'builtinImmutable',
    })
    expect(service.removeTasksFromQueue(['zzz'])).toEqual({
      ok: false,
      code: 'notFound',
    })
    expect(service.removeTasksFromQueue(['a']).ok).toBe(true)
    expect(service.getEntry('a')?.queueId).toBe(MAIN_QUEUE_ID)
  })

  it('reorders entries and backfills missing tasks into Main', () => {
    insertTask('a')
    insertTask('b')
    expect(service.reconcileMembership([{ id: 'a' }, { id: 'b' }])).toEqual([
      'a',
      'b',
    ])
    expect(service.reconcileMembership([{ id: 'a' }])).toEqual([])
    expect(service.moveEntries(['b'], 'top').ok).toBe(true)
    expect(service.listEntries(MAIN_QUEUE_ID).map((e) => e.taskId)).toEqual([
      'b',
      'a',
    ])
    expect(service.moveEntries(['zzz'], 'up')).toEqual({
      ok: false,
      code: 'notFound',
    })
  })

  it('stores and deletes descriptions', () => {
    insertTask('a')
    expect(service.setTaskDescription('a', 'hello').ok).toBe(true)
    expect(service.getTaskDescription('a')).toBe('hello')
    expect(service.setTaskDescription('a', '').ok).toBe(true)
    expect(service.getTaskDescription('a')).toBe('')
    expect(service.setTaskDescription('nope', 'x')).toEqual({
      ok: false,
      code: 'notFound',
    })
  })
})

describe('DownloadQueueService run state', () => {
  it('holds unfinished idle members when a queue starts', async () => {
    const id = await createQueue('Night', { retries: 2 })
    insertTask('paused')
    insertTask('failed', TaskStatus.Error)
    insertTask('active', TaskStatus.Downloading)
    insertTask('done', TaskStatus.Completed)
    for (const taskId of ['paused', 'failed', 'active', 'done']) {
      service.assign(taskId, { queueId: id, state: 'manual' })
    }
    db.prepare('UPDATE task_queue_entries SET attempts = 2').run()

    expect(service.startQueue(id, 'user')).toEqual({
      ok: true,
      value: undefined,
    })
    expect(
      service.listEntries(id).map((e) => [e.taskId, e.state, e.attempts])
    ).toEqual([
      ['paused', 'waiting', 0],
      ['failed', 'waiting', 0],
      ['active', 'manual', 0],
      ['done', 'manual', 0],
    ])
    expect(service.getQueue(id)?.runtime).toMatchObject({
      running: true,
      startedBy: 'user',
    })
    expect(service.startQueue('nope', 'user')).toEqual({
      ok: false,
      code: 'notFound',
    })
  })

  it('arms the scheduled stop and consumes the window when stopped', async () => {
    const id = await createQueue('Day', {
      schedule: {
        mode: 'daily',
        days: [0, 1, 2, 3, 4, 5, 6],
        startTime: '09:00',
        stopTime: '17:00',
      },
    })
    service.startQueue(id, 'user')
    expect(service.getQueue(id)?.runtime).toEqual({
      running: true,
      startedBy: 'user',
      scheduledStopAt: Date.UTC(2026, 9, 5, 17),
      lastScheduleKey: 'daily:2026-10-05T09:00',
    })
    service.stopQueue(id)
    expect(service.getQueue(id)?.runtime).toEqual({
      running: false,
      startedBy: null,
      scheduledStopAt: null,
      lastScheduleKey: 'daily:2026-10-05T09:00',
    })
    const view = service.snapshot().queues.find((queue) => queue.id === id)
    expect(view?.nextStartAt).toBe(Date.UTC(2026, 9, 6, 9))
    expect(view?.nextStopAt).toBe(Date.UTC(2026, 9, 6, 17))
  })

  it('completes a run once and runs the allowed post-actions', async () => {
    const id = await createQueue('Night', {
      postActions: { openPath: '/done', power: 'shutdown' },
    })
    insertTask('a', TaskStatus.Completed)
    service.startQueue(id, 'user')
    const first = service.completeQueue(id, ['a'])
    await first.postActions
    expect(first.completed).toBe(true)
    expect(service.completeQueue(id, ['a']).completed).toBe(false)
    expect(emit).toHaveBeenCalledWith(Events.QueueCompleted, {
      queueId: id,
      name: 'Night',
    })
    expect(
      emit.mock.calls.filter(([channel]) => channel === Events.QueueCompleted)
    ).toHaveLength(1)
    expect(host.openPath).toHaveBeenCalledWith('/done')
    expect(host.requestPowerAction).toHaveBeenCalledWith('shutdown', {
      queueId: id,
      taskIds: ['a'],
    })
  })

  it('passes only completed downloads to the power action', async () => {
    const id = await createQueue('Night', {
      postActions: { openPath: null, power: 'shutdown' },
    })
    insertTask('done', TaskStatus.Completed)
    insertTask('seeding', TaskStatus.Seeding)
    insertTask('failed', TaskStatus.Error)
    insertTask('removed', TaskStatus.Removed)
    service.startQueue(id, 'user')
    await service.completeQueue(id, [
      'done',
      'failed',
      'seeding',
      'removed',
      'gone',
    ]).postActions
    expect(host.requestPowerAction).toHaveBeenCalledExactlyOnceWith(
      'shutdown',
      { queueId: id, taskIds: ['done', 'seeding'] }
    )
  })

  it('skips the power action when no download completed', async () => {
    const id = await createQueue('Night', {
      postActions: { openPath: '/done', power: 'shutdown' },
    })
    insertTask('failed', TaskStatus.Error)
    service.startQueue(id, 'user')
    const result = service.completeQueue(id, ['failed', 'gone'])
    await result.postActions
    expect(result.completed).toBe(true)
    expect(host.requestPowerAction).not.toHaveBeenCalled()
    expect(host.openPath).toHaveBeenCalledWith('/done')
    expect(emit).toHaveBeenCalledWith(Events.QueueCompleted, {
      queueId: id,
      name: 'Night',
    })
  })

  it('skips post-actions the host no longer supports', async () => {
    const id = await createQueue('Night', {
      postActions: { openPath: '/done', power: 'quit' },
    })
    capabilities = { powerActions: [], openPath: false }
    service.startQueue(id, 'user')
    await service.completeQueue(id, []).postActions
    expect(host.openPath).not.toHaveBeenCalled()
    expect(host.requestPowerAction).not.toHaveBeenCalled()
  })
})

describe('DownloadQueueService snapshots and events', () => {
  it('coalesces QueuesChanged and bumps the revision per mutation', async () => {
    const before = service.snapshot().revision
    await createQueue('A')
    await createQueue('B')
    expect(service.snapshot().revision).toBe(before + 2)
    expect(emit).not.toHaveBeenCalledWith(Events.QueuesChanged)
    vi.advanceTimersByTime(QUEUES_CHANGED_COALESCE_MS)
    expect(
      emit.mock.calls.filter(([channel]) => channel === Events.QueuesChanged)
    ).toEqual([[Events.QueuesChanged]])
  })

  it('reports capabilities and the Main queue in the snapshot', () => {
    const snapshot = service.snapshot()
    expect(snapshot.capabilities).toEqual(capabilities)
    expect(snapshot.queues[0]).toMatchObject({
      id: MAIN_QUEUE_ID,
      builtin: true,
      config: DEFAULT_QUEUE_CONFIG,
      nextStartAt: null,
      nextStopAt: null,
    })
  })

  it('notifies change listeners with the mutation kind', async () => {
    const listener = vi.fn()
    const unsubscribe = service.onChange(listener)
    await createQueue('A')
    insertTask('a')
    service.setTaskDescription('a', 'x')
    unsubscribe()
    await createQueue('B')
    expect(listener.mock.calls).toEqual([['config'], ['description']])
  })
})
