import type { EventBus } from '@core/events/event-bus'
import { getLogger } from '@core/logger'
import { Events } from '@shared/protocol/events'
import type { DownloadTask } from '@shared/types/task'
import type { DownloadQueueService } from './queue-service'

const log = getLogger('queue-membership-sync')

export interface QueueMembershipSyncDeps {
  service: Pick<DownloadQueueService, 'reconcileMembership' | 'getEntry'>
  /** Current tasks (`taskManager.getAll()`). */
  getTasks: () => readonly Pick<DownloadTask, 'id'>[]
  eventBus: Pick<EventBus, 'on' | 'off'>
}

/**
 * Gives every published task a queue entry without waiting for the next app
 * start. `CreateTaskDeps.queueAdmission` only covers the shared create path;
 * tasks published by other producers (the magnet metadata tracker, the
 * media/mux coordinator, engine-orphan adoption) are appended to the Main
 * queue on the next `Events.TaskUpdated`.
 *
 * Tasks that already have an entry are remembered in memory, so a steady
 * stream of progress updates costs no database work. A task whose row is not
 * yet persisted cannot get an entry (the entry references it) and is retried
 * on a later update.
 */
export class QueueMembershipSync {
  private readonly known = new Set<string>()
  private started = false

  constructor(private readonly deps: QueueMembershipSyncDeps) {}

  start(): void {
    if (this.started) return
    this.started = true
    this.deps.eventBus.on(Events.TaskUpdated, this.sync)
    this.sync()
  }

  dispose(): void {
    if (!this.started) return
    this.started = false
    this.deps.eventBus.off(Events.TaskUpdated, this.sync)
    this.known.clear()
  }

  /** Backfills tasks that are not known to have an entry. */
  readonly sync = (): void => {
    const tasks = this.deps.getTasks()
    if (this.known.size > tasks.length) {
      const current = new Set(tasks.map((task) => task.id))
      for (const taskId of this.known) {
        if (!current.has(taskId)) this.known.delete(taskId)
      }
    }
    const unknown = tasks.filter((task) => !this.known.has(task.id))
    if (unknown.length === 0) return
    try {
      const added = new Set(this.deps.service.reconcileMembership(unknown))
      for (const { id } of unknown) {
        if (added.has(id) || this.deps.service.getEntry(id) !== null) {
          this.known.add(id)
        }
      }
    } catch (err) {
      log.warn({ err }, 'queue membership backfill failed')
    }
  }
}
