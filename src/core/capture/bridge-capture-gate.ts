import type { ConfirmDirectCapture } from '@core/bridge-receiver/bridge-receiver'
import { MAIN_QUEUE_ID } from '@shared/schemas/download-queue'
import type {
  DownloadCaptureCoordinator,
  DownloadCaptureInput,
} from './download-capture-coordinator'

const MAX_REFERER_LENGTH = 8192
const MAX_SUGGESTED_NAME_LENGTH = 1024

export interface BridgeCaptureGateDeps {
  coordinator: Pick<DownloadCaptureCoordinator, 'request'>
  /** Reads `settings.app.confirmBrowserDownloads` on every submit. */
  isEnabled: () => boolean
  /** Queue preselected in the dialog. Defaults to the Main queue. */
  defaultQueueId?: () => string
}

/**
 * The `confirmCapture` dependency of `BridgeReceiver`: while browser-download
 * confirmation is enabled, each direct submit waits for the user's decision
 * in the capture dialog. Resolves `null` while the setting is off.
 *
 * A capture the shared schema refuses (it cannot be shown to the user)
 * resolves `later`, the same fallback as the timeout: the download is kept,
 * but nothing starts without the user's consent.
 */
export function createBridgeCaptureGate(
  deps: BridgeCaptureGateDeps
): ConfirmDirectCapture {
  return async (adapted, params, token) => {
    if (!deps.isEnabled()) return null
    const headerReferer = Object.entries(adapted.sanitizedHeaders).find(
      ([name]) => name.toLowerCase() === 'referer'
    )?.[1]
    const referer = headerReferer ?? adapted.pageUrl
    const estimated = params.meta.estimatedBytes
    const pageTitle = params.source.pageTitle.trim()
    const input: DownloadCaptureInput = {
      url: adapted.primaryUrl,
      ...(referer && referer.length <= MAX_REFERER_LENGTH ? { referer } : {}),
      suggestedName: adapted.finalName.slice(0, MAX_SUGGESTED_NAME_LENGTH),
      saveDir: adapted.saveDir,
      sizeBytes:
        estimated !== undefined && Number.isFinite(estimated)
          ? Math.floor(estimated)
          : null,
      queueId: deps.defaultQueueId?.() ?? MAIN_QUEUE_ID,
      ...(pageTitle ? { pageTitle } : {}),
    }
    try {
      return await deps.coordinator.request(input, token)
    } catch {
      return { action: 'later' }
    }
  }
}
