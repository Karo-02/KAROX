import {
  type ProbeDownloadUrlResult,
  probeDownloadUrlRequestSchema,
} from '@shared/schemas/download-capture'
import {
  type DirectResourceProxyOptionsProvider,
  type DirectResourceRequestOptions,
  DirectResourceValidatorService,
} from './direct-resource-validator'

/** Upper bound for one `Queries.ProbeDownloadUrl` round trip. */
export const PROBE_DOWNLOAD_URL_TIMEOUT_MS = 8_000

export interface ProbeDownloadUrlDeps {
  /**
   * The applied download-proxy snapshot plus aria2's User-Agent, the same
   * provider the shells pass as `getDirectResourceProxyOptions`. `null` means
   * the proxy policy is not applied yet; the probe then fails rather than
   * risk a request outside the configured proxy.
   */
  getProxyOptions: DirectResourceProxyOptionsProvider
  /** Defaults to a service bounded by `timeoutMs`. */
  validator?: Pick<DirectResourceValidatorService, 'probeDetails'>
  timeoutMs?: number
}

const FAILED: ProbeDownloadUrlResult = { ok: false }

/**
 * Handler for `Queries.ProbeDownloadUrl`: the filename, size, and resume
 * support of an http(s) URL before a task exists. Never throws; any invalid
 * request, refused route, HTTP failure, or timeout yields `{ ok: false }`.
 */
export function createProbeDownloadUrlHandler(
  deps: ProbeDownloadUrlDeps
): (raw: unknown) => Promise<ProbeDownloadUrlResult> {
  const timeoutMs = deps.timeoutMs ?? PROBE_DOWNLOAD_URL_TIMEOUT_MS
  const validator =
    deps.validator ?? new DirectResourceValidatorService(undefined, timeoutMs)

  const probe = async (raw: unknown): Promise<ProbeDownloadUrlResult> => {
    const parsed = probeDownloadUrlRequestSchema.safeParse(raw)
    if (!parsed.success) return FAILED
    const proxyOptions = deps.getProxyOptions()
    if (proxyOptions === null) return FAILED

    const { url, referer, userAgent, cookie } = parsed.data
    const headers: Record<string, string> = {}
    if (referer) headers.referer = referer
    if (cookie) headers.cookie = cookie
    const options: DirectResourceRequestOptions = {
      ...proxyOptions,
      ...(userAgent ? { userAgent } : {}),
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
    }
    const details = await validator.probeDetails(url, options)
    if (!details) return FAILED
    return {
      ok: true,
      filename: details.filename,
      sizeBytes: details.contentLength,
      resumable: details.acceptsRanges,
    }
  }

  return async (raw) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timedOut = new Promise<ProbeDownloadUrlResult>((resolve) => {
      timer = setTimeout(() => resolve(FAILED), timeoutMs)
    })
    try {
      // The service bounds its request with the same timeout; this outer
      // bound also covers proxy client setup.
      return await Promise.race([probe(raw).catch(() => FAILED), timedOut])
    } finally {
      clearTimeout(timer)
    }
  }
}
