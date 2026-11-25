import { transport } from '@renderer/lib/transport'
import { Commands } from '@shared/protocol/commands'
import {
  type ResolveDownloadCaptureRequest,
  type ResolveDownloadCaptureResult,
  resolveDownloadCaptureResultSchema,
} from '@shared/schemas/download-capture'

/**
 * Report the user's decision on a pending browser capture. Rejects when the
 * host fails; resolves `{ ok: false }` when the capture is unknown or was
 * already settled (for example by its timeout).
 */
export async function resolveDownloadCapture(
  request: ResolveDownloadCaptureRequest
): Promise<ResolveDownloadCaptureResult> {
  const response = await transport.invoke(
    Commands.ResolveDownloadCapture,
    request
  )
  const parsed = resolveDownloadCaptureResultSchema.safeParse(response)
  return parsed.success ? parsed.data : { ok: false }
}
