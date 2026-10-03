import type Database from 'better-sqlite3'
import type { SchemaObjectDefinition } from './v1'

/**
 * Download queues, task queue membership, and task descriptions. Memberships
 * and descriptions are task-owned and cascade with task deletion; a queue
 * with members cannot be deleted until they are moved elsewhere.
 */
export const V8_SCHEMA_OBJECTS: readonly SchemaObjectDefinition[] = [
  {
    name: 'download_queues',
    sql: `CREATE TABLE download_queues (
    queue_id TEXT NOT NULL PRIMARY KEY
      CHECK (typeof(queue_id) = 'text' AND length(queue_id) BETWEEN 1 AND 64),
    builtin INTEGER NOT NULL DEFAULT 0 CHECK (builtin IN (0, 1)),
    sort_order INTEGER NOT NULL,
    config TEXT NOT NULL CHECK (typeof(config) = 'text' AND json_valid(config)),
    runtime TEXT NOT NULL DEFAULT '{}'
      CHECK (typeof(runtime) = 'text' AND json_valid(runtime)),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) WITHOUT ROWID`,
  },
  {
    name: 'task_queue_entries',
    sql: `CREATE TABLE task_queue_entries (
    motrix_id TEXT NOT NULL PRIMARY KEY
      CHECK (typeof(motrix_id) = 'text' AND length(motrix_id) > 0),
    queue_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    state TEXT NOT NULL DEFAULT 'manual'
      CHECK (state IN ('waiting', 'released', 'manual')),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    FOREIGN KEY (motrix_id) REFERENCES tasks(motrix_id) ON DELETE CASCADE,
    FOREIGN KEY (queue_id) REFERENCES download_queues(queue_id)
      ON DELETE RESTRICT
  ) WITHOUT ROWID`,
  },
  {
    name: 'idx_task_queue_entries_queue_position',
    sql: `CREATE INDEX idx_task_queue_entries_queue_position
    ON task_queue_entries(queue_id, position)`,
  },
  {
    name: 'task_descriptions',
    sql: `CREATE TABLE task_descriptions (
    motrix_id TEXT NOT NULL PRIMARY KEY
      CHECK (typeof(motrix_id) = 'text' AND length(motrix_id) > 0),
    description TEXT NOT NULL
      CHECK (typeof(description) = 'text' AND length(description) BETWEEN 1 AND 4096),
    FOREIGN KEY (motrix_id) REFERENCES tasks(motrix_id) ON DELETE CASCADE
  ) WITHOUT ROWID`,
  },
]

export const V8_TABLES = [
  'download_queues',
  'task_queue_entries',
  'task_descriptions',
] as const

/**
 * Frozen snapshot of the rows v8 seeds. Like the DDL above, these values are
 * historical and must not follow later changes to the shared queue defaults.
 */
export const V8_MAIN_QUEUE_ID = 'main'
export const V8_MAIN_QUEUE_CONFIG_JSON = JSON.stringify({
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

export const v8 = {
  version: 8,
  up(db: Database.Database): void {
    for (const object of V8_SCHEMA_OBJECTS) db.exec(object.sql)
    const now = Date.now()
    db.prepare(
      `INSERT INTO download_queues
         (queue_id, builtin, sort_order, config, runtime, created_at, updated_at)
       VALUES (?, 1, 0, json(?), '{}', ?, ?)`
    ).run(V8_MAIN_QUEUE_ID, V8_MAIN_QUEUE_CONFIG_JSON, now, now)
    // Every existing task joins Main under user control, oldest first.
    db.prepare(
      `INSERT INTO task_queue_entries (motrix_id, queue_id, position, state)
       SELECT motrix_id, ?, ROW_NUMBER() OVER (ORDER BY created_at, motrix_id),
              'manual'
       FROM tasks
       WHERE typeof(motrix_id) = 'text' AND length(motrix_id) > 0`
    ).run(V8_MAIN_QUEUE_ID)
  },
}
