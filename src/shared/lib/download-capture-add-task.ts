import type { AddTaskUrlParams } from '@shared/schemas/add-task'
import type { DownloadCaptureRequest } from '@shared/schemas/download-capture'

/**
 * The add-task window parameters that present a pending browser capture in
 * the "download file info" dialog (`Events.SetAddTaskMode`).
 */
export function captureRequestToAddTaskParams(
  request: DownloadCaptureRequest
): AddTaskUrlParams {
  const filename = request.suggestedName.trim()
  return {
    mode: 'links',
    intent: 'capture',
    source: request.source,
    captureId: request.captureId,
    url: request.url,
    saveDir: request.saveDir,
    queueId: request.queueId,
    ...(filename ? { filename } : {}),
    ...(request.sizeBytes === null ? {} : { sizeBytes: request.sizeBytes }),
    ...(request.referer ? { referer: request.referer } : {}),
  }
}
