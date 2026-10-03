import type { DownloadCaptureCoordinator } from '@core/capture/download-capture-coordinator'
import type { QueueHostActions } from '@core/queue/queue-host-actions'
import { QueueRepository } from '@core/queue/queue-repository'
import { DownloadQueueService } from '@core/queue/queue-service'
import { MotrixDatabase } from '@core/session/motrix-database'
import type { DownloadTask } from '@shared/types/task'
import { vi } from 'vitest'

/** A queue service that holds nothing; for shell tests that do not exercise
 *  queues. */
export function makeQueueServiceStub(): DownloadQueueService {
  return {
    assign: vi.fn(),
    noteUserControl: vi.fn(),
    isHeld: vi.fn(() => false),
    getEntry: vi.fn(() => null),
  } as unknown as DownloadQueueService
}

export function makeCaptureCoordinatorStub(): Pick<
  DownloadCaptureCoordinator,
  'resolve' | 'listPending'
> {
  return {
    resolve: vi.fn(() => false),
    listPending: vi.fn(() => []),
  }
}

/**
 * A real queue service over an in-memory database. `insertTask` writes the
 * parent row a queue entry references; call `close()` after the test.
 */
export function makeInMemoryQueueService(options: {
  host: QueueHostActions
  getTasks?: () => readonly DownloadTask[]
}) {
  const motrixDb = new MotrixDatabase(':memory:')
  motrixDb.init()
  const service = new DownloadQueueService({
    repository: new QueueRepository(motrixDb.database),
    eventBus: { emit: () => {} },
    host: options.host,
    ...(options.getTasks ? { getTasks: options.getTasks } : {}),
  })
  return {
    service,
    insertTask(id: string) {
      motrixDb.database
        .prepare(
          `INSERT INTO tasks (motrix_id, name, task_type, created_at, updated_at)
           VALUES (?, ?, 'http', 1, 1)`
        )
        .run(id, id)
    },
    close() {
      service.dispose()
      motrixDb.close()
    },
  }
}
