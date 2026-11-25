import {
  DEFAULT_QUEUE_CONFIG,
  downloadQueueConfigSchema,
  MAIN_QUEUE_ID,
  queueRuntimeSchema,
} from '@shared/schemas/download-queue'
import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { migrate, StaleSchemaError } from '.'
import { v1 } from './v1'
import { v2 } from './v2'
import { v3 } from './v3'
import { v4 } from './v4'
import { v5 } from './v5'
import { v6 } from './v6'
import { v7 } from './v7'
import {
  V8_MAIN_QUEUE_CONFIG_JSON,
  V8_MAIN_QUEUE_ID,
  V8_SCHEMA_OBJECTS,
} from './v8'

function openMemory(): Database.Database {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  return db
}

function openV7(): Database.Database {
  const db = openMemory()
  db.exec(`CREATE TABLE schema_version (
    version INTEGER PRIMARY KEY,
    applied_at INTEGER NOT NULL
  )`)
  for (const migration of [v1, v2, v3, v4, v5, v6, v7]) {
    migration.up(db)
    db.prepare('INSERT INTO schema_version VALUES (?, 1)').run(
      migration.version
    )
  }
  return db
}

function insertTask(db: Database.Database, id: string, createdAt: number) {
  db.prepare(
    `INSERT INTO tasks (motrix_id, name, task_type, created_at, updated_at)
     VALUES (?, ?, 'http', ?, ?)`
  ).run(id, id, createdAt, createdAt)
}

function staleReason(db: Database.Database): string | null {
  try {
    migrate(db)
    return null
  } catch (error) {
    expect(error).toBeInstanceOf(StaleSchemaError)
    return (error as StaleSchemaError).reason
  }
}

describe('download queue migration v8', () => {
  it('creates the exact v8 objects and the builtin Main queue on a fresh database', () => {
    const db = openMemory()
    migrate(db)

    expect(
      db.prepare('SELECT MAX(version) AS v FROM schema_version').get()
    ).toEqual({ v: 8 })
    const names = (
      db
        .prepare(
          `SELECT name FROM sqlite_master WHERE name IN (${V8_SCHEMA_OBJECTS.map(() => '?').join(', ')})`
        )
        .all(...V8_SCHEMA_OBJECTS.map((object) => object.name)) as Array<{
        name: string
      }>
    ).map((row) => row.name)
    expect(names.sort()).toEqual(
      V8_SCHEMA_OBJECTS.map((object) => object.name).sort()
    )

    const rows = db.prepare('SELECT * FROM download_queues').all() as Array<{
      queue_id: string
      builtin: number
      sort_order: number
      config: string
      runtime: string
    }>
    expect(rows).toHaveLength(1)
    const [main] = rows
    expect(main).toMatchObject({
      queue_id: MAIN_QUEUE_ID,
      builtin: 1,
      sort_order: 0,
      runtime: '{}',
    })
    expect(main.config).toBe(V8_MAIN_QUEUE_CONFIG_JSON)
    expect(downloadQueueConfigSchema.parse(JSON.parse(main.config))).toEqual({
      ...DEFAULT_QUEUE_CONFIG,
      name: null,
    })
    expect(queueRuntimeSchema.parse(JSON.parse(main.runtime))).toEqual(
      queueRuntimeSchema.parse({})
    )
    expect(db.prepare('SELECT * FROM task_queue_entries').all()).toEqual([])

    const changes = db.prepare('SELECT total_changes() AS count').get()
    expect(() => migrate(db)).not.toThrow()
    expect(db.prepare('SELECT total_changes() AS count').get()).toEqual(changes)
    db.close()
  })

  it("seeds a frozen Main snapshot that still matches today's queue defaults", () => {
    // The literal is historical: if the shared defaults change, this test
    // fails so the change is a conscious decision, never a silent edit of v8.
    expect(V8_MAIN_QUEUE_ID).toBe(MAIN_QUEUE_ID)
    expect(JSON.parse(V8_MAIN_QUEUE_CONFIG_JSON)).toEqual({
      name: null,
      icon: 'default',
      maxConcurrent: 3,
      schedule: { mode: 'none' },
      startOnAppStartup: false,
      retries: 0,
      speedLimit: 0,
      postActions: { openPath: null, power: 'none' },
      defaultSaveDir: null,
    })
    expect(
      downloadQueueConfigSchema.parse(JSON.parse(V8_MAIN_QUEUE_CONFIG_JSON))
    ).toEqual({ ...DEFAULT_QUEUE_CONFIG, name: null })
  })

  it('backfills every v7 task into Main in created_at order', () => {
    const db = openV7()
    insertTask(db, 'late', 300)
    insertTask(db, 'early', 100)
    insertTask(db, 'tie-b', 200)
    insertTask(db, 'tie-a', 200)

    migrate(db)

    expect(
      db
        .prepare(
          `SELECT motrix_id, queue_id, position, state, attempts
           FROM task_queue_entries ORDER BY position`
        )
        .all()
    ).toEqual([
      {
        motrix_id: 'early',
        queue_id: 'main',
        position: 1,
        state: 'manual',
        attempts: 0,
      },
      {
        motrix_id: 'tie-a',
        queue_id: 'main',
        position: 2,
        state: 'manual',
        attempts: 0,
      },
      {
        motrix_id: 'tie-b',
        queue_id: 'main',
        position: 3,
        state: 'manual',
        attempts: 0,
      },
      {
        motrix_id: 'late',
        queue_id: 'main',
        position: 4,
        state: 'manual',
        attempts: 0,
      },
    ])
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    db.close()
  })

  it('cascades queue membership and descriptions with task deletion', () => {
    const db = openMemory()
    migrate(db)
    insertTask(db, 'task', 1)
    db.prepare(
      `INSERT INTO task_queue_entries (motrix_id, queue_id, position)
       VALUES ('task', 'main', 1)`
    ).run()
    db.prepare(
      `INSERT INTO task_descriptions (motrix_id, description)
       VALUES ('task', 'note')`
    ).run()

    db.prepare("DELETE FROM tasks WHERE motrix_id = 'task'").run()

    expect(db.prepare('SELECT * FROM task_queue_entries').all()).toEqual([])
    expect(db.prepare('SELECT * FROM task_descriptions').all()).toEqual([])
    db.close()
  })

  it('restricts deleting a queue that still has members', () => {
    const db = openMemory()
    migrate(db)
    db.prepare(
      `INSERT INTO download_queues
         (queue_id, sort_order, config, created_at, updated_at)
       VALUES ('night', 1, '{}', 1, 1)`
    ).run()
    insertTask(db, 'task', 1)
    db.prepare(
      `INSERT INTO task_queue_entries (motrix_id, queue_id, position)
       VALUES ('task', 'night', 1)`
    ).run()

    expect(() =>
      db.prepare("DELETE FROM download_queues WHERE queue_id = 'night'").run()
    ).toThrow(/FOREIGN KEY/)
    db.prepare("DELETE FROM tasks WHERE motrix_id = 'task'").run()
    expect(() =>
      db.prepare("DELETE FROM download_queues WHERE queue_id = 'night'").run()
    ).not.toThrow()
    db.close()
  })

  it('enforces column constraints', () => {
    const db = openMemory()
    migrate(db)
    insertTask(db, 'task', 1)
    for (const sql of [
      `INSERT INTO download_queues (queue_id, sort_order, config, created_at, updated_at)
       VALUES ('bad-json', 1, 'not json', 1, 1)`,
      `INSERT INTO download_queues (queue_id, sort_order, config, created_at, updated_at)
       VALUES ('', 1, '{}', 1, 1)`,
      `INSERT INTO download_queues (queue_id, sort_order, config, runtime, created_at, updated_at)
       VALUES ('bad-runtime', 1, '{}', '{', 1, 1)`,
      `INSERT INTO task_queue_entries (motrix_id, queue_id, position, state)
       VALUES ('task', 'main', 1, 'running')`,
      `INSERT INTO task_queue_entries (motrix_id, queue_id, position)
       VALUES ('task', 'missing', 1)`,
      `INSERT INTO task_queue_entries (motrix_id, queue_id, position)
       VALUES ('ghost', 'main', 1)`,
      `INSERT INTO task_queue_entries (motrix_id, queue_id, position, attempts)
       VALUES ('task', 'main', 1, -1)`,
      `INSERT INTO task_descriptions (motrix_id, description)
       VALUES ('task', '')`,
      `INSERT INTO task_descriptions (motrix_id, description)
       VALUES ('task', '${'x'.repeat(4097)}')`,
    ]) {
      expect(() => db.prepare(sql).run(), sql).toThrow()
    }
    db.close()
  })

  it.each([
    [
      'a weakened membership table',
      `DROP TABLE task_queue_entries;
       CREATE TABLE task_queue_entries (
         motrix_id TEXT NOT NULL PRIMARY KEY,
         queue_id TEXT NOT NULL,
         position INTEGER NOT NULL,
         state TEXT NOT NULL DEFAULT 'manual',
         attempts INTEGER NOT NULL DEFAULT 0
       ) WITHOUT ROWID;
       CREATE INDEX idx_task_queue_entries_queue_position
         ON task_queue_entries(queue_id, position);`,
    ],
    ['a missing description table', 'DROP TABLE task_descriptions'],
    [
      'a missing position index',
      'DROP INDEX idx_task_queue_entries_queue_position',
    ],
    [
      'an unexpected unique index',
      'CREATE UNIQUE INDEX extra_queue_position ON task_queue_entries(queue_id, position)',
    ],
    [
      'an unexpected trigger',
      `CREATE TRIGGER ignore_descriptions
       BEFORE INSERT ON task_descriptions
       BEGIN
         SELECT RAISE(IGNORE);
       END`,
    ],
    [
      'a missing Main queue',
      "DELETE FROM download_queues WHERE queue_id = 'main'",
    ],
    [
      'a non-builtin Main queue',
      "UPDATE download_queues SET builtin = 0 WHERE queue_id = 'main'",
    ],
  ])('rejects %s as a stale download queue schema', (_label, sql) => {
    const db = openMemory()
    migrate(db)
    db.exec(sql)
    expect(staleReason(db)).toBe('download_queue_schema_missing')
    db.close()
  })
})
