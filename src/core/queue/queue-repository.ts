import {
  DEFAULT_QUEUE_CONFIG,
  DEFAULT_QUEUE_RUNTIME,
  type DownloadQueueConfig,
  downloadQueueConfigInputSchema,
  downloadQueueConfigSchema,
  MAIN_QUEUE_ID,
  MAX_TASK_DESCRIPTION_LENGTH,
  type QueueEntry,
  type QueueEntryState,
  type QueueMoveDirection,
  type QueueRuntime,
  queueEntrySchema,
  queueEntryStateSchema,
  queueIdSchema,
  queueRuntimeInputSchema,
  queueRuntimeSchema,
} from '@shared/schemas/download-queue'
import type Database from 'better-sqlite3'

export interface DownloadQueueRecord {
  id: string
  builtin: boolean
  order: number
  config: DownloadQueueConfig
  runtime: QueueRuntime
  createdAt: number
  updatedAt: number
}

export interface InsertQueueInput {
  id: string
  config: DownloadQueueConfig
  runtime?: QueueRuntime
  now: number
}

interface QueueRow {
  queue_id: string
  builtin: number
  sort_order: number
  config: string
  runtime: string
  created_at: number
  updated_at: number
}

interface EntryRow {
  motrix_id: string
  queue_id: string
  position: number
  state: string
  attempts: number
}

// Persisted JSON recovers field by field; a value that is not an object at
// all recovers to the defaults instead of failing every queue read.
const storedConfigSchema = downloadQueueConfigSchema.catch(DEFAULT_QUEUE_CONFIG)
const storedRuntimeSchema = queueRuntimeSchema.catch(DEFAULT_QUEUE_RUNTIME)

function parseStoredJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function toRecord(row: QueueRow): DownloadQueueRecord {
  return {
    id: row.queue_id,
    builtin: row.builtin === 1,
    order: row.sort_order,
    config: storedConfigSchema.parse(parseStoredJson(row.config)),
    runtime: storedRuntimeSchema.parse(parseStoredJson(row.runtime)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function toEntry(row: EntryRow): QueueEntry {
  return queueEntrySchema.parse({
    taskId: row.motrix_id,
    queueId: row.queue_id,
    position: row.position,
    state: row.state,
    attempts: row.attempts,
  })
}

/** Serializes a configuration, rejecting (never defaulting) invalid fields. */
function serializeConfig(config: DownloadQueueConfig): string {
  return JSON.stringify(downloadQueueConfigInputSchema.parse(config))
}

function serializeRuntime(runtime: QueueRuntime): string {
  return JSON.stringify(queueRuntimeInputSchema.parse(runtime))
}

function reorder(
  ids: readonly string[],
  selected: ReadonlySet<string>,
  direction: QueueMoveDirection
): string[] {
  const next = [...ids]
  switch (direction) {
    case 'top':
      return [
        ...next.filter((id) => selected.has(id)),
        ...next.filter((id) => !selected.has(id)),
      ]
    case 'bottom':
      return [
        ...next.filter((id) => !selected.has(id)),
        ...next.filter((id) => selected.has(id)),
      ]
    case 'up':
      for (let index = 1; index < next.length; index++) {
        const current = next[index] as string
        const previous = next[index - 1] as string
        if (selected.has(current) && !selected.has(previous)) {
          next[index - 1] = current
          next[index] = previous
        }
      }
      return next
    case 'down':
      for (let index = next.length - 2; index >= 0; index--) {
        const current = next[index] as string
        const following = next[index + 1] as string
        if (selected.has(current) && !selected.has(following)) {
          next[index + 1] = current
          next[index] = following
        }
      }
      return next
  }
}

/**
 * SQLite persistence for download queues, task queue membership, and task
 * descriptions. Membership and description rows are task-owned and cascade
 * with task deletion in the same transaction. The builtin Main queue is
 * created by migration v8 and cannot be deleted here.
 */
export class QueueRepository {
  constructor(private readonly db: Database.Database) {}

  // ── Queues ──

  listQueues(): DownloadQueueRecord[] {
    return (
      this.db
        .prepare('SELECT * FROM download_queues ORDER BY sort_order, queue_id')
        .all() as QueueRow[]
    ).map(toRecord)
  }

  getQueue(queueId: string): DownloadQueueRecord | null {
    const row = this.db
      .prepare('SELECT * FROM download_queues WHERE queue_id = ?')
      .get(queueId) as QueueRow | undefined
    return row ? toRecord(row) : null
  }

  /** Appends a non-builtin queue after the existing ones. Throws when the id
   *  is taken or the configuration is invalid. */
  insertQueue(input: InsertQueueInput): DownloadQueueRecord {
    const id = queueIdSchema.parse(input.id)
    const config = serializeConfig(input.config)
    const runtime = serializeRuntime(input.runtime ?? DEFAULT_QUEUE_RUNTIME)
    this.db
      .prepare(
        `INSERT INTO download_queues
           (queue_id, builtin, sort_order, config, runtime, created_at, updated_at)
         SELECT ?, 0, COALESCE(MAX(sort_order), -1) + 1, ?, ?, ?, ?
         FROM download_queues`
      )
      .run(id, config, runtime, input.now, input.now)
    return this.getQueue(id) as DownloadQueueRecord
  }

  /** Replaces a queue's configuration; `false` when the queue is unknown. */
  updateQueueConfig(
    queueId: string,
    config: DownloadQueueConfig,
    now: number
  ): boolean {
    const value = serializeConfig(config)
    return (
      this.db
        .prepare(
          `UPDATE download_queues SET config = ?, updated_at = ?
           WHERE queue_id = ?`
        )
        .run(value, now, queueId).changes > 0
    )
  }

  /** Replaces a queue's runtime state; `false` when the queue is unknown. */
  updateQueueRuntime(
    queueId: string,
    runtime: QueueRuntime,
    now: number
  ): boolean {
    const value = serializeRuntime(runtime)
    return (
      this.db
        .prepare(
          `UPDATE download_queues SET runtime = ?, updated_at = ?
           WHERE queue_id = ?`
        )
        .run(value, now, queueId).changes > 0
    )
  }

  /**
   * Deletes a non-builtin queue in one transaction, first appending its
   * members to Main in their current order. Members the queue had released
   * become user-controlled (`manual`); held (`waiting`) members stay held.
   * Returns the moved task ids, or `null` when the queue is unknown. Throws
   * for the builtin queue.
   */
  deleteQueueMovingEntries(queueId: string): string[] | null {
    return this.db.transaction(() => {
      const queue = this.db
        .prepare('SELECT builtin FROM download_queues WHERE queue_id = ?')
        .get(queueId) as { builtin: number } | undefined
      if (!queue) return null
      if (queue.builtin === 1) {
        throw new Error(`Builtin queue ${queueId} cannot be deleted`)
      }
      const moved = (
        this.db
          .prepare(
            `SELECT motrix_id FROM task_queue_entries
             WHERE queue_id = ? ORDER BY position, motrix_id`
          )
          .all(queueId) as Array<{ motrix_id: string }>
      ).map((row) => row.motrix_id)
      const base = this.nextPosition(MAIN_QUEUE_ID)
      const move = this.db.prepare(
        `UPDATE task_queue_entries
         SET queue_id = ?,
             position = ?,
             state = CASE state WHEN 'released' THEN 'manual' ELSE state END
         WHERE motrix_id = ?`
      )
      moved.forEach((taskId, index) => {
        move.run(MAIN_QUEUE_ID, base + index, taskId)
      })
      this.db
        .prepare('DELETE FROM download_queues WHERE queue_id = ?')
        .run(queueId)
      return moved
    })()
  }

  // ── Entries ──

  /** Entries ordered by queue and position, optionally for one queue. */
  listEntries(queueId?: string): QueueEntry[] {
    const rows =
      queueId === undefined
        ? this.db
            .prepare(
              `SELECT * FROM task_queue_entries
               ORDER BY queue_id, position, motrix_id`
            )
            .all()
        : this.db
            .prepare(
              `SELECT * FROM task_queue_entries
               WHERE queue_id = ? ORDER BY position, motrix_id`
            )
            .all(queueId)
    return (rows as EntryRow[]).map(toEntry)
  }

  getEntry(taskId: string): QueueEntry | null {
    const row = this.db
      .prepare('SELECT * FROM task_queue_entries WHERE motrix_id = ?')
      .get(taskId) as EntryRow | undefined
    return row ? toEntry(row) : null
  }

  /**
   * Places a task in a queue with the given state. A task already in that
   * queue keeps its position and retry count; a task joining a queue is
   * appended to it with a fresh retry count. Throws when the task or queue
   * does not exist.
   */
  upsertEntry(
    taskId: string,
    queueId: string,
    state: QueueEntryState
  ): QueueEntry {
    const validState = queueEntryStateSchema.parse(state)
    return this.db.transaction(() => {
      const existing = this.getEntry(taskId)
      if (existing?.queueId === queueId) {
        this.db
          .prepare(
            'UPDATE task_queue_entries SET state = ? WHERE motrix_id = ?'
          )
          .run(validState, taskId)
      } else {
        this.db
          .prepare(
            `INSERT INTO task_queue_entries
               (motrix_id, queue_id, position, state, attempts)
             VALUES (?, ?, ?, ?, 0)
             ON CONFLICT(motrix_id) DO UPDATE SET
               queue_id = excluded.queue_id,
               position = excluded.position,
               state = excluded.state,
               attempts = 0`
          )
          .run(taskId, queueId, this.nextPosition(queueId), validState)
      }
      return this.getEntry(taskId) as QueueEntry
    })()
  }

  /**
   * Moves the given tasks within their own queues. `up`/`down` move each
   * selected task past one unselected neighbor; `top`/`bottom` move the
   * selection to that end. The selection keeps its relative order.
   */
  moveEntries(taskIds: readonly string[], direction: QueueMoveDirection): void {
    const selected = new Set(taskIds)
    this.db.transaction(() => {
      const queueIds = new Set(
        [...selected].flatMap((taskId) => {
          const entry = this.getEntry(taskId)
          return entry ? [entry.queueId] : []
        })
      )
      const setPosition = this.db.prepare(
        'UPDATE task_queue_entries SET position = ? WHERE motrix_id = ?'
      )
      for (const queueId of queueIds) {
        const entries = this.listEntries(queueId)
        const ordered = reorder(
          entries.map((entry) => entry.taskId),
          selected,
          direction
        )
        ordered.forEach((taskId, index) => {
          const position = index + 1
          if (
            entries[index]?.taskId !== taskId ||
            entries[index]?.position !== position
          ) {
            setPosition.run(position, taskId)
          }
        })
      }
    })()
  }

  /** Sets the state of the given tasks' entries; returns how many changed. */
  setEntryState(taskIds: readonly string[], state: QueueEntryState): number {
    const validState = queueEntryStateSchema.parse(state)
    const update = this.db.prepare(
      'UPDATE task_queue_entries SET state = ? WHERE motrix_id = ?'
    )
    return this.db.transaction(() =>
      taskIds.reduce(
        (changes, taskId) => changes + update.run(validState, taskId).changes,
        0
      )
    )()
  }

  /** Returns the new attempt count, or `null` when the task has no entry. */
  incrementAttempts(taskId: string): number | null {
    const row = this.db
      .prepare(
        `UPDATE task_queue_entries SET attempts = attempts + 1
         WHERE motrix_id = ? RETURNING attempts`
      )
      .get(taskId) as { attempts: number } | undefined
    return row?.attempts ?? null
  }

  resetAttempts(queueId: string): void {
    this.db
      .prepare('UPDATE task_queue_entries SET attempts = 0 WHERE queue_id = ?')
      .run(queueId)
  }

  /**
   * Appends persisted tasks that have no entry to Main as user-controlled,
   * in the given order. Ids without a task row are skipped. Returns the ids
   * that were added.
   */
  backfillMissing(taskIds: readonly string[]): string[] {
    return this.db.transaction(() => {
      const insert = this.db.prepare(
        `INSERT INTO task_queue_entries (motrix_id, queue_id, position, state)
         SELECT motrix_id, ?, ?, 'manual' FROM tasks
         WHERE motrix_id = ?
           AND NOT EXISTS (
             SELECT 1 FROM task_queue_entries WHERE motrix_id = tasks.motrix_id
           )`
      )
      const added: string[] = []
      for (const taskId of new Set(taskIds)) {
        const position = this.nextPosition(MAIN_QUEUE_ID)
        if (insert.run(MAIN_QUEUE_ID, position, taskId).changes > 0) {
          added.push(taskId)
        }
      }
      return added
    })()
  }

  // ── Descriptions ──

  /** The task's description, or `''` when it has none. */
  getDescription(taskId: string): string {
    const row = this.db
      .prepare('SELECT description FROM task_descriptions WHERE motrix_id = ?')
      .get(taskId) as { description: string } | undefined
    return row?.description ?? ''
  }

  /**
   * Stores a description; `''` deletes it. Returns `false` when there is no
   * such task. Throws when the description is too long.
   */
  setDescription(taskId: string, description: string): boolean {
    if (description.length > MAX_TASK_DESCRIPTION_LENGTH) {
      throw new RangeError('Task description is too long')
    }
    return this.db.transaction(() => {
      const exists =
        this.db
          .prepare('SELECT 1 FROM tasks WHERE motrix_id = ?')
          .get(taskId) !== undefined
      if (!exists) return false
      if (description === '') {
        this.db
          .prepare('DELETE FROM task_descriptions WHERE motrix_id = ?')
          .run(taskId)
      } else {
        this.db
          .prepare(
            `INSERT INTO task_descriptions (motrix_id, description) VALUES (?, ?)
             ON CONFLICT(motrix_id) DO UPDATE SET description = excluded.description`
          )
          .run(taskId, description)
      }
      return true
    })()
  }

  private nextPosition(queueId: string): number {
    const row = this.db
      .prepare(
        `SELECT COALESCE(MAX(position), 0) + 1 AS next
         FROM task_queue_entries WHERE queue_id = ?`
      )
      .get(queueId) as { next: number }
    return row.next
  }
}
