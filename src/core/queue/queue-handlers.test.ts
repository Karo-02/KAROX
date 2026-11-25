import { MotrixDatabase } from '@core/session/motrix-database'
import { Commands } from '@shared/protocol/commands'
import { Queries } from '@shared/protocol/queries'
import {
  MAIN_QUEUE_ID,
  MAX_QUEUES,
  type QueueCommandResult,
  type QueueHostCapabilities,
  queueCommandResultSchema,
  queuesSnapshotSchema,
} from '@shared/schemas/download-queue'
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
import { createQueueHandlers } from './queue-handlers'
import { QueueRepository } from './queue-repository'
import { DownloadQueueService } from './queue-service'

let motrixDb: MotrixDatabase
let db: Database.Database
let service: DownloadQueueService
let capabilities: QueueHostCapabilities
let resolveDirectory: Mock<(dir: string) => Promise<string>>
let evaluate: Mock<() => void>
let handlers: ReturnType<typeof createQueueHandlers>
let nextId: number

function command(
  channel: keyof typeof Commands,
  payload: unknown
): Promise<QueueCommandResult> {
  const handler = handlers.commands[Commands[channel]]
  if (!handler) throw new Error(`missing handler ${channel}`)
  return handler(payload) as Promise<QueueCommandResult>
}

function insertTask(id: string): void {
  db.prepare(
    `INSERT INTO tasks (motrix_id, name, task_type, created_at, updated_at)
     VALUES (?, ?, 'http', 1, 1)`
  ).run(id, id)
  service.assign(id, { state: 'manual' })
}

async function createQueue(name: string): Promise<string> {
  const result = await command('CreateQueue', { name })
  if (!result.ok) throw new Error(result.error.code)
  const queue = result.snapshot.queues.find((q) => q.config.name === name)
  return queue?.id as string
}

const failure = (code: string) => ({ ok: false, error: { code } })

beforeEach(() => {
  vi.useFakeTimers()
  motrixDb = new MotrixDatabase(':memory:')
  motrixDb.init()
  db = motrixDb.database
  capabilities = { powerActions: ['sleep'], openPath: false }
  resolveDirectory = vi.fn(async (dir: string) => dir)
  nextId = 0
  service = new DownloadQueueService({
    repository: new QueueRepository(db),
    eventBus: { emit: vi.fn() },
    host: { capabilities: () => capabilities, resolveDirectory },
    createQueueId: () => `queue-${++nextId}`,
  })
  evaluate = vi.fn()
  handlers = createQueueHandlers(service, { evaluate })
})

afterEach(() => {
  service.dispose()
  motrixDb.close()
  vi.useRealTimers()
})

describe('createQueueHandlers', () => {
  it('registers every queue channel', () => {
    expect(Object.keys(handlers.commands).sort()).toEqual(
      [
        Commands.CreateQueue,
        Commands.UpdateQueue,
        Commands.DeleteQueue,
        Commands.StartQueue,
        Commands.StopQueue,
        Commands.AssignTasksToQueue,
        Commands.MoveQueueEntries,
        Commands.RemoveTasksFromQueue,
        Commands.SetTaskDescription,
      ].sort()
    )
    expect(Object.keys(handlers.queries).sort()).toEqual(
      [Queries.ListQueues, Queries.GetTaskDescription].sort()
    )
  })

  it('returns a schema-valid snapshot on success', async () => {
    const result = await command('CreateQueue', { name: 'Night' })
    expect(queueCommandResultSchema.safeParse(result).success).toBe(true)
    expect(result.ok).toBe(true)
    const listed = await handlers.queries[Queries.ListQueues]?.()
    expect(queuesSnapshotSchema.safeParse(listed).success).toBe(true)
  })

  it.each([
    ['CreateQueue', { name: '' }],
    ['CreateQueue', { name: 'x', maxConcurrent: 0 }],
    ['CreateQueue', { name: 'x', unknown: true }],
    ['UpdateQueue', { queueId: MAIN_QUEUE_ID, patch: { retries: 99 } }],
    ['DeleteQueue', {}],
    ['StartQueue', { queueId: '' }],
    ['StopQueue', null],
    ['AssignTasksToQueue', { taskIds: [], queueId: MAIN_QUEUE_ID }],
    ['MoveQueueEntries', { taskIds: ['a'], direction: 'sideways' }],
    ['RemoveTasksFromQueue', { taskIds: 'a' }],
    ['SetTaskDescription', { taskId: 'a', description: 'x'.repeat(5000) }],
  ] as const)('rejects an invalid %s payload', async (channel, payload) => {
    expect(await command(channel, payload)).toEqual(failure('invalid'))
  })

  it('maps notFound', async () => {
    expect(
      await command('UpdateQueue', { queueId: 'nope', patch: { retries: 1 } })
    ).toEqual(failure('notFound'))
    expect(await command('DeleteQueue', { queueId: 'nope' })).toEqual(
      failure('notFound')
    )
    expect(await command('StartQueue', { queueId: 'nope' })).toEqual(
      failure('notFound')
    )
    expect(await command('StopQueue', { queueId: 'nope' })).toEqual(
      failure('notFound')
    )
    expect(
      await command('AssignTasksToQueue', { taskIds: ['t'], queueId: 'nope' })
    ).toEqual(failure('notFound'))
    expect(
      await command('MoveQueueEntries', { taskIds: ['t'], direction: 'up' })
    ).toEqual(failure('notFound'))
    expect(await command('RemoveTasksFromQueue', { taskIds: ['t'] })).toEqual(
      failure('notFound')
    )
    expect(
      await command('SetTaskDescription', { taskId: 't', description: 'x' })
    ).toEqual(failure('notFound'))
  })

  it('maps builtinImmutable for Main', async () => {
    insertTask('t')
    expect(
      await command('UpdateQueue', {
        queueId: MAIN_QUEUE_ID,
        patch: { name: 'Mine' },
      })
    ).toEqual(failure('builtinImmutable'))
    expect(await command('DeleteQueue', { queueId: MAIN_QUEUE_ID })).toEqual(
      failure('builtinImmutable')
    )
    expect(await command('RemoveTasksFromQueue', { taskIds: ['t'] })).toEqual(
      failure('builtinImmutable')
    )
  })

  it('maps nameTaken and limitReached', async () => {
    await createQueue('Night')
    expect(await command('CreateQueue', { name: ' NIGHT ' })).toEqual(
      failure('nameTaken')
    )
    const other = await createQueue('Day')
    expect(
      await command('UpdateQueue', {
        queueId: other,
        patch: { name: 'night' },
      })
    ).toEqual(failure('nameTaken'))
    for (let index = 3; index < MAX_QUEUES; index++) {
      await createQueue(`Q${index}`)
    }
    expect(await command('CreateQueue', { name: 'Last' })).toEqual(
      failure('limitReached')
    )
  })

  it('maps unsupportedAction for power actions and open paths', async () => {
    expect(
      await command('CreateQueue', {
        name: 'Off',
        postActions: { openPath: null, power: 'shutdown' },
      })
    ).toEqual(failure('unsupportedAction'))
    expect(
      await command('UpdateQueue', {
        queueId: MAIN_QUEUE_ID,
        patch: { postActions: { openPath: '/x', power: 'none' } },
      })
    ).toEqual(failure('unsupportedAction'))
    expect(
      (
        await command('UpdateQueue', {
          queueId: MAIN_QUEUE_ID,
          patch: { postActions: { openPath: null, power: 'sleep' } },
        })
      ).ok
    ).toBe(true)
  })

  it('maps invalidDirectory when the host rejects the directory', async () => {
    resolveDirectory.mockRejectedValueOnce(new Error('outside root'))
    expect(
      await command('UpdateQueue', {
        queueId: MAIN_QUEUE_ID,
        patch: { defaultSaveDir: '/etc' },
      })
    ).toEqual(failure('invalidDirectory'))
    resolveDirectory.mockResolvedValueOnce('/data/downloads')
    const result = await command('UpdateQueue', {
      queueId: MAIN_QUEUE_ID,
      patch: { defaultSaveDir: '/downloads' },
    })
    expect(
      result.ok &&
        result.snapshot.queues.find((q) => q.id === MAIN_QUEUE_ID)?.config
          .defaultSaveDir
    ).toBe('/data/downloads')
  })

  it('maps unexpected failures to unavailable', async () => {
    vi.spyOn(service, 'deleteQueue').mockImplementation(() => {
      throw new Error('disk I/O error')
    })
    expect(await command('DeleteQueue', { queueId: 'x' })).toEqual(
      failure('unavailable')
    )
  })

  it('starts and stops queues and requests an evaluation', async () => {
    const id = await createQueue('Night')
    const started = await command('StartQueue', { queueId: id })
    expect(
      started.ok &&
        started.snapshot.queues.find((q) => q.id === id)?.runtime.running
    ).toBe(true)
    const stopped = await command('StopQueue', { queueId: id })
    expect(
      stopped.ok &&
        stopped.snapshot.queues.find((q) => q.id === id)?.runtime.running
    ).toBe(false)
    expect(evaluate).toHaveBeenCalledTimes(2)
  })

  it('assigns, moves and removes tasks', async () => {
    const id = await createQueue('Night')
    insertTask('a')
    insertTask('b')
    expect(
      (
        await command('AssignTasksToQueue', {
          taskIds: ['a', 'b'],
          queueId: id,
          hold: false,
        })
      ).ok
    ).toBe(true)
    const moved = await command('MoveQueueEntries', {
      taskIds: ['b'],
      direction: 'top',
    })
    expect(
      moved.ok &&
        moved.snapshot.entries
          .filter((entry) => entry.queueId === id)
          .map((entry) => entry.taskId)
    ).toEqual(['b', 'a'])
    expect((await command('RemoveTasksFromQueue', { taskIds: ['a'] })).ok).toBe(
      true
    )
    expect(service.getEntry('a')?.queueId).toBe(MAIN_QUEUE_ID)
  })

  it('sets and reads task descriptions', async () => {
    insertTask('a')
    expect(
      await command('SetTaskDescription', { taskId: 'a', description: 'hi' })
    ).toEqual({ ok: true })
    const query = handlers.queries[Queries.GetTaskDescription]
    expect(await query?.({ taskId: 'a' })).toEqual({ description: 'hi' })
    expect(await query?.({ taskId: '' })).toEqual({ description: '' })
  })
})
