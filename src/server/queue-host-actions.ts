import type { QueueHostCapabilities } from '@shared/schemas/download-queue'
import type { ServerDownloadPathPolicy } from './download-path-policy'

/**
 * Structural copy of the plan's core `QueueHostActions` contract.
 * TODO(WP3-composition): replace with the interface exported by
 * `@core/queue/queue-host-actions` once it lands.
 */
export interface QueueHostActionsContract {
  capabilities(): QueueHostCapabilities
  resolveDirectory(dir: string): Promise<string>
  openPath?(path: string): Promise<void>
  requestPowerAction?(
    action: QueueHostCapabilities['powerActions'][number],
    ctx: { queueId: string; taskIds: string[] }
  ): Promise<void>
}

/**
 * The server never opens files or changes the power state of its host, so it
 * provides neither `openPath` nor `requestPowerAction`.
 */
export function createServerQueueHostActions(deps: {
  pathPolicy: Pick<ServerDownloadPathPolicy, 'authorizeDirectory'>
}): QueueHostActionsContract {
  return {
    capabilities: () => ({ powerActions: [], openPath: false }),
    resolveDirectory: async (dir) =>
      (await deps.pathPolicy.authorizeDirectory(dir)).canonicalPath,
  }
}
