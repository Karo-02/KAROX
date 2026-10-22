import {
  type LinkBatchCoordinator as Coordinator,
  LinkBatchCoordinator,
  type LinkBatchPresenter,
} from '@core/capture/link-batch-coordinator'
import type { LinkBatchHandlerDeps } from '@core/capture/link-batch-handlers'
import { LinkBatchService } from '@core/capture/link-batch-service'
import type { DownloadQueueService } from '@core/queue/queue-service'
import type { EventChannel } from '@shared/protocol/events'
import { vi } from 'vitest'

/** Link batch deps that hold nothing; for shell tests that do not exercise
 *  the link picker. */
export function makeLinkBatchStub(): LinkBatchHandlerDeps {
  return {
    coordinator: { offer: vi.fn(), listPending: vi.fn(() => []) },
    service: {
      resolve: vi.fn(),
      probe: vi.fn(async () => []),
      addLinks: vi.fn(),
    },
  }
}

/**
 * A real coordinator and service over a fake create-task function, for
 * shell wiring tests. `events` records what the coordinator emitted.
 */
export function makeLinkBatchRuntime(opts: {
  createTask: (request: unknown) => Promise<unknown>
  queues: Pick<DownloadQueueService, 'getQueue' | 'updateQueue'>
  presenter?: LinkBatchPresenter
}): LinkBatchHandlerDeps & {
  coordinator: Coordinator
  events: Array<[EventChannel, unknown]>
} {
  const events: Array<[EventChannel, unknown]> = []
  const coordinator = new LinkBatchCoordinator({
    emit: (channel, payload) => events.push([channel, payload]),
    presenter: opts.presenter ?? { present: () => 'no-client' },
    log: { info: vi.fn(), warn: vi.fn() },
  })
  const service = new LinkBatchService({
    coordinator,
    createTask: opts.createTask,
    queues: opts.queues,
    getDefaultSaveDir: () => '/downloads',
    resolveSaveDir: async (dir) => dir,
    getSettings: () => ({ linkTextAsDescription: false }),
    probeUrl: async () => ({ ok: false }),
    log: { info: vi.fn(), warn: vi.fn() },
  })
  return { coordinator, service, events }
}
