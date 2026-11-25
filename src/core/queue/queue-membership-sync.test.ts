import { EventBus } from '@core/events/event-bus'
import { MotrixDatabase } from '@core/session/motrix-database'
import { Events } from '@shared/protocol/events'
import { MAIN_QUEUE_ID } from '@shared/schemas/download-queue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { noQueueHostCapabilities } from './queue-host-actions'
import { QueueMembershipSync } from './queue-membership-sync'
import { QueueRepository } from './queue-repository'
import { DownloadQueueService } from './queue-service'

let motrixDb: MotrixDatabase
let eventBus: EventBus
let service: DownloadQueueService
let tasks: { id: string }[]
let sync: QueueMembershipSync

function persistTaskRow(id: string): void {
  motrixDb.database
    .prepare(
      `INSERT INTO tasks (motrix_id, name, task_type, created_at, updated_at)
       VALUES (?, ?, 'magnet', 1, 1)`
    )
    .run(id, id)
}

beforeEach(() => {
  motrixDb = new MotrixDatabase(':memory:')
  motrixDb.init()
  eventBus = new EventBus()
  tasks = []
  service = new DownloadQueueService({
    repository: new QueueRepository(motrixDb.database),
    eventBus,
    host: {
      capabilities: noQueueHostCapabilities,
      resolveDirectory: async (dir) => dir,
    },
    getTasks: () => tasks as never,
  })
  sync = new QueueMembershipSync({
    service,
    getTasks: () => tasks,
    eventBus,
  })
})

afterEach(() => {
  sync.dispose()
  service.dispose()
  motrixDb.close()
})

describe('QueueMembershipSync', () => {
  it('admits a task published outside the create path to Main on the next TaskUpdated', () => {
    sync.start()
    // A magnet metadata fetch persists its parent row and publishes the task
    // without going through CreateTaskDeps.queueAdmission.
    persistTaskRow('magnet-1')
    tasks.push({ id: 'magnet-1' })
    expect(service.getEntry('magnet-1')).toBeNull()

    eventBus.emit(Events.TaskUpdated, tasks)

    expect(service.getEntry('magnet-1')).toMatchObject({
      queueId: MAIN_QUEUE_ID,
      state: 'manual',
    })
  })

  it('keeps an existing placement and does not query known tasks again', () => {
    persistTaskRow('held')
    service.assign('held', { state: 'waiting' })
    tasks.push({ id: 'held' })
    const reconcile = vi.spyOn(service, 'reconcileMembership')
    sync.start()
    expect(service.getEntry('held')?.state).toBe('waiting')
    expect(reconcile).toHaveBeenCalledTimes(1)

    eventBus.emit(Events.TaskUpdated, tasks)
    eventBus.emit(Events.TaskUpdated, tasks)
    expect(reconcile).toHaveBeenCalledTimes(1)
  })

  it('retries a task whose row is not persisted yet', () => {
    sync.start()
    tasks.push({ id: 'late' })
    eventBus.emit(Events.TaskUpdated, tasks)
    expect(service.getEntry('late')).toBeNull()

    persistTaskRow('late')
    eventBus.emit(Events.TaskUpdated, tasks)
    expect(service.getEntry('late')?.queueId).toBe(MAIN_QUEUE_ID)
  })

  it('stops listening once disposed', () => {
    sync.start()
    sync.dispose()
    persistTaskRow('after')
    tasks.push({ id: 'after' })
    eventBus.emit(Events.TaskUpdated, tasks)
    expect(service.getEntry('after')).toBeNull()
  })
})
