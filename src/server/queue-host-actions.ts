import type { QueueHostActions } from '@core/queue/queue-host-actions'
import type { ServerDownloadPathPolicy } from './download-path-policy'

/**
 * The server never opens files or changes the power state of its host, so it
 * provides neither `openPath` nor `requestPowerAction`.
 */
export function createServerQueueHostActions(deps: {
  pathPolicy: Pick<ServerDownloadPathPolicy, 'authorizeDirectory'>
}): QueueHostActions {
  return {
    capabilities: () => ({ powerActions: [], openPath: false }),
    resolveDirectory: async (dir) =>
      (await deps.pathPolicy.authorizeDirectory(dir)).canonicalPath,
  }
}
