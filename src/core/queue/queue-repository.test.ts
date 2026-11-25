import { MotrixDatabase } from '@core/session/motrix-database'
import {
  DEFAULT_QUEUE_CONFIG,
  DEFAULT_QUEUE_RUNTIME,
  type DownloadQueueConfig,
  MAIN_QUEUE_ID,
} from '@shared/schemas/download-queue'
import type Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { QueueRepository } from './queue-repository'

let motrixDb: MotrixDatabase
let db: Database.Database
let repo: QueueRepository

function insertTask(id: string, createdAt = 1): void {
  db.prepare(
    `INSERT INTO tasks (motrix_id, name, task_type, created_at, updated_at)
     VALUES (?, ?, 'http', ?, ?)`
  ).run(id, id, createdAt, createdAt)
}

function config(patch: Partial<DownloadQueueConfig> = {}): DownloadQueueConfig {
  return { ...DEFAULT_QUEUE_CONFIG, name: 'Night', ...patch }
}

function order(queueId: string): string[] {
  return repo.listEntries(queueId).map((entry) => entry.taskId)
}

beforeEach(() => {
  motrixDb = new MotrixDatabase(':memory:')
  motrixDb.init()
  db = motrixDb.database
  repo = new QueueRepository(db)
})

afterEach(() => {
  motrixDb.close()
})

describe('QueueRepository queues', () => {
  it('lists the builtin Main queue created by the migration', () => {
    expect(repo.listQueues()).toEqual([
      {
        id: MAIN_QUEUE_ID,
        builtin: true,
        order: 0,
        config: DEFAULT_QUEUE_CONFIG,
        runtime: DEFAULT_QUEUE_RUNTIME,
        createdAt: expect.any(Number),
        updatedAt: expect.any(Number),
      },
    ])
  })

  it('inserts, updates, and reads queues in order', () => {
    const night = repo.insertQueue({ id: 'night', config: config(), now: 10 })
    expect(night).toMatchObject({
      id: 'night',
      builtin: false,
      order: 1,
      config: config(),
      runtime: DEFAULT_QUEUE_RUNTIME,
      createdAt: 10,
      updatedAt: 10,
    })
    repo.insertQueue({
      id: 'later',
      config: config({ name: 'Later', icon: 'archive' }),
      now: 11,
    })
    expect(repo.listQueues().map((queue) => queue.id)).toEqual([
      'main',
      'night',
      'later',
    ])

    expect(
      repo.updateQueueConfig('night', config({ maxConcurrent: 1 }), 20)
    ).toBe(true)
    const runtime = {
      running: true,
      startedBy: 'schedule' as const,
      scheduledStopAt: 1000,
      lastScheduleKey: 'daily:2026-10-03',
    }
    expect(repo.updateQueueRuntime('night', runtime, 21)).toBe(true)
    expect(repo.getQueue('night')).toMatchObject({
      config: { maxConcurrent: 1 },
      runtime,
      updatedAt: 21,
    })
    expect(repo.updateQueueConfig('missing', config(), 1)).toBe(false)
    expect(repo.updateQueueRuntime('missing', runtime, 1)).toBe(false)
    expect(repo.getQueue('missing')).toBeNull()
    expect(() =>
      repo.insertQueue({ id: 'night', config: config(), now: 1 })
    ).toThrow()
  })

  it('rejects invalid configurations and runtime instead of storing defaults', () => {
    for (const invalid of [
      config({ maxConcurrent: 0 }),
      config({ name: '' }),
      { ...config(), extra: true } as DownloadQueueConfig,
      config({
        schedule: {
          mode: 'daily',
          days: [],
          startTime: '09:00',
          stopTime: null,
        },
      }),
      config({ postActions: { openPath: '', power: 'none' } }),
    ]) {
      expect(() =>
        repo.insertQueue({ id: 'bad', config: invalid, now: 1 })
      ).toThrow()
      expect(() => repo.updateQueueConfig(MAIN_QUEUE_ID, invalid, 1)).toThrow()
    }
    expect(repo.getQueue('bad')).toBeNull()
    expect(repo.getQueue(MAIN_QUEUE_ID)?.config).toEqual(DEFAULT_QUEUE_CONFIG)
    expect(() =>
      repo.updateQueueRuntime(
        MAIN_QUEUE_ID,
        { ...DEFAULT_QUEUE_RUNTIME, running: 'yes' as unknown as boolean },
        1
      )
    ).toThrow()
    expect(() =>
      repo.insertQueue({ id: '', config: config(), now: 1 })
    ).toThrow()
  })

  it('rejects text that is not JSON at the database level and recovers malformed stored values on read', () => {
    expect(() =>
      db
        .prepare(
          "UPDATE download_queues SET config = 'not json' WHERE queue_id = 'main'"
        )
        .run()
    ).toThrow(/CHECK/)
    db.prepare(
      `UPDATE download_queues
       SET config = '{"maxConcurrent":"many","icon":"night"}', runtime = '[]'
       WHERE queue_id = 'main'`
    ).run()
    expect(repo.getQueue(MAIN_QUEUE_ID)).toMatchObject({
      config: { ...DEFAULT_QUEUE_CONFIG, icon: 'night' },
      runtime: DEFAULT_QUEUE_RUNTIME,
    })
  })

  it('moves members to the end of Main in order when deleting a queue', () => {
    for (const id of ['m1', 'a', 'b', 'c']) insertTask(id)
    repo.insertQueue({ id: 'night', config: config(), now: 1 })
    repo.upsertEntry('m1', MAIN_QUEUE_ID, 'manual')
    repo.upsertEntry('c', 'night', 'released')
    repo.upsertEntry('a', 'night', 'waiting')
    repo.upsertEntry('b', 'night', 'manual')
    repo.moveEntries(['c'], 'bottom')
    expect(order('night')).toEqual(['a', 'b', 'c'])
    repo.incrementAttempts('c')

    expect(repo.deleteQueueMovingEntries('night')).toEqual(['a', 'b', 'c'])

    expect(repo.getQueue('night')).toBeNull()
    expect(repo.listEntries(MAIN_QUEUE_ID)).toEqual([
      expect.objectContaining({ taskId: 'm1', position: 1, state: 'manual' }),
      expect.objectContaining({ taskId: 'a', position: 2, state: 'waiting' }),
      expect.objectContaining({ taskId: 'b', position: 3, state: 'manual' }),
      expect.objectContaining({
        taskId: 'c',
        position: 4,
        state: 'manual',
        attempts: 1,
      }),
    ])
    expect(repo.deleteQueueMovingEntries('night')).toBeNull()
    expect(() => repo.deleteQueueMovingEntries(MAIN_QUEUE_ID)).toThrow(
      /Builtin/
    )
    expect(repo.getQueue(MAIN_QUEUE_ID)).not.toBeNull()
  })
})

describe('QueueRepository entries', () => {
  it('appends to a queue, keeps the position within the same queue, and resets attempts on a move', () => {
    for (const id of ['a', 'b']) insertTask(id)
    repo.insertQueue({ id: 'night', config: config(), now: 1 })
    expect(repo.upsertEntry('a', MAIN_QUEUE_ID, 'manual')).toEqual({
      taskId: 'a',
      queueId: MAIN_QUEUE_ID,
      position: 1,
      state: 'manual',
      attempts: 0,
    })
    repo.upsertEntry('b', MAIN_QUEUE_ID, 'manual')
    repo.incrementAttempts('a')
    expect(repo.upsertEntry('a', MAIN_QUEUE_ID, 'waiting')).toMatchObject({
      position: 1,
      state: 'waiting',
      attempts: 1,
    })
    expect(repo.upsertEntry('a', 'night', 'waiting')).toMatchObject({
      queueId: 'night',
      position: 1,
      attempts: 0,
    })
    expect(() => repo.upsertEntry('ghost', MAIN_QUEUE_ID, 'manual')).toThrow()
    expect(() => repo.upsertEntry('b', 'missing', 'manual')).toThrow()
  })

  it('moves selected entries up, down, to the top, and to the bottom', () => {
    for (const id of ['a', 'b', 'c', 'd', 'e']) {
      insertTask(id)
      repo.upsertEntry(id, MAIN_QUEUE_ID, 'waiting')
    }
    repo.moveEntries(['c', 'e'], 'up')
    expect(order(MAIN_QUEUE_ID)).toEqual(['a', 'c', 'b', 'e', 'd'])
    repo.moveEntries(['a', 'c'], 'up')
    expect(order(MAIN_QUEUE_ID)).toEqual(['a', 'c', 'b', 'e', 'd'])
    repo.moveEntries(['a', 'b'], 'down')
    expect(order(MAIN_QUEUE_ID)).toEqual(['c', 'a', 'e', 'b', 'd'])
    repo.moveEntries(['b', 'd'], 'top')
    expect(order(MAIN_QUEUE_ID)).toEqual(['b', 'd', 'c', 'a', 'e'])
    repo.moveEntries(['d', 'b'], 'bottom')
    expect(order(MAIN_QUEUE_ID)).toEqual(['c', 'a', 'e', 'b', 'd'])
    expect(
      repo.listEntries(MAIN_QUEUE_ID).map((entry) => entry.position)
    ).toEqual([1, 2, 3, 4, 5])
    repo.moveEntries(['missing'], 'top')
    expect(order(MAIN_QUEUE_ID)).toEqual(['c', 'a', 'e', 'b', 'd'])
  })

  it('updates states and attempts', () => {
    for (const id of ['a', 'b']) {
      insertTask(id)
      repo.upsertEntry(id, MAIN_QUEUE_ID, 'waiting')
    }
    expect(repo.setEntryState(['a', 'b', 'missing'], 'released')).toBe(2)
    expect(repo.getEntry('a')?.state).toBe('released')
    expect(() =>
      repo.setEntryState(['a'], 'running' as unknown as 'manual')
    ).toThrow()
    expect(repo.incrementAttempts('a')).toBe(1)
    expect(repo.incrementAttempts('a')).toBe(2)
    expect(repo.incrementAttempts('missing')).toBeNull()
    repo.resetAttempts(MAIN_QUEUE_ID)
    expect(repo.getEntry('a')?.attempts).toBe(0)
  })

  it('backfills only persisted tasks without an entry, appending to Main', () => {
    for (const id of ['a', 'b', 'c']) insertTask(id)
    repo.insertQueue({ id: 'night', config: config(), now: 1 })
    repo.upsertEntry('a', 'night', 'waiting')
    expect(repo.backfillMissing(['c', 'a', 'ghost', 'b', 'c'])).toEqual([
      'c',
      'b',
    ])
    expect(order(MAIN_QUEUE_ID)).toEqual(['c', 'b'])
    expect(repo.getEntry('a')?.queueId).toBe('night')
    expect(repo.getEntry('ghost')).toBeNull()
  })

  it('cascades the entry and description when the task is deleted', () => {
    insertTask('a')
    repo.upsertEntry('a', MAIN_QUEUE_ID, 'manual')
    repo.setDescription('a', 'note')

    motrixDb.deleteTask('a')

    expect(repo.getEntry('a')).toBeNull()
    expect(repo.getDescription('a')).toBe('')
    expect(
      db.prepare('SELECT COUNT(*) AS n FROM task_descriptions').get()
    ).toEqual({ n: 0 })
  })

  it('restricts deleting a queue row that still has members', () => {
    insertTask('a')
    repo.insertQueue({ id: 'night', config: config(), now: 1 })
    repo.upsertEntry('a', 'night', 'waiting')
    expect(() =>
      db.prepare("DELETE FROM download_queues WHERE queue_id = 'night'").run()
    ).toThrow(/FOREIGN KEY/)
  })
})

describe('QueueRepository descriptions', () => {
  it('stores, replaces, and deletes descriptions', () => {
    insertTask('a')
    expect(repo.getDescription('a')).toBe('')
    expect(repo.setDescription('a', 'first')).toBe(true)
    expect(repo.setDescription('a', 'second')).toBe(true)
    expect(repo.getDescription('a')).toBe('second')
    expect(repo.setDescription('a', '')).toBe(true)
    expect(repo.getDescription('a')).toBe('')
    expect(repo.setDescription('ghost', 'note')).toBe(false)
    expect(() => repo.setDescription('a', 'x'.repeat(4097))).toThrow(RangeError)
  })
})
