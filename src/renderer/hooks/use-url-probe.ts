import { transport } from '@renderer/lib/transport'
import { Queries } from '@shared/protocol/queries'
import {
  type ProbeDownloadUrlRequest,
  probeDownloadUrlResultSchema,
} from '@shared/schemas/download-capture'
import { useEffect, useRef, useState } from 'react'

/** Pause after the last URL edit before a new probe goes out. */
export const PROBE_DEBOUNCE_MS = 400

export interface ProbeHeaders {
  referer?: string
  userAgent?: string
  cookie?: string
}

export type UrlProbeState =
  | { status: 'idle' }
  | { status: 'probing' }
  | {
      status: 'done'
      /** False when the host could not reach the URL. */
      ok: boolean
      sizeBytes: number | null
      filename: string | null
    }

export interface UrlProbeResult {
  sizeBytes: number | null
  filename: string | null
}

interface UseUrlProbeOptions {
  /** The URL to probe, or null while there is nothing to probe. */
  url: string | null
  /** Latest request headers; read when a probe is sent, never a trigger. */
  getHeaders: () => ProbeHeaders
  /** Called with each answer that is still current. */
  onResult?: (result: UrlProbeResult) => void
}

function buildRequest(url: string, headers: ProbeHeaders) {
  const request: ProbeDownloadUrlRequest = { url }
  for (const key of ['referer', 'userAgent', 'cookie'] as const) {
    const value = headers[key]?.trim()
    if (value) request[key] = value
  }
  return request
}

/**
 * Ask the host for a URL's size and file name through
 * `Queries.ProbeDownloadUrl`. The first probe is sent as soon as there is a
 * URL; later URL edits are debounced. A response only counts while it is
 * the answer to the latest request, so a slow reply for an old URL never
 * overwrites a newer one.
 */
export function useUrlProbe({
  url,
  getHeaders,
  onResult,
}: UseUrlProbeOptions): UrlProbeState {
  const [state, setState] = useState<UrlProbeState>({ status: 'idle' })
  const requestCounter = useRef(0)
  const probedBefore = useRef(false)
  const getHeadersRef = useRef(getHeaders)
  const onResultRef = useRef(onResult)
  getHeadersRef.current = getHeaders
  onResultRef.current = onResult

  useEffect(() => {
    if (!url) {
      setState({ status: 'idle' })
      return
    }
    const request = ++requestCounter.current
    setState({ status: 'probing' })

    const run = async () => {
      let next: UrlProbeState
      try {
        const response = await transport.invoke(
          Queries.ProbeDownloadUrl,
          buildRequest(url, getHeadersRef.current())
        )
        const parsed = probeDownloadUrlResultSchema.safeParse(response)
        next =
          parsed.success && parsed.data.ok
            ? {
                status: 'done',
                ok: true,
                sizeBytes: parsed.data.sizeBytes,
                filename: parsed.data.filename,
              }
            : { status: 'done', ok: false, sizeBytes: null, filename: null }
      } catch {
        next = { status: 'done', ok: false, sizeBytes: null, filename: null }
      }
      if (request !== requestCounter.current) return
      setState(next)
      if (next.status === 'done') {
        onResultRef.current?.({
          sizeBytes: next.sizeBytes,
          filename: next.filename,
        })
      }
    }

    const immediate = !probedBefore.current
    probedBefore.current = true
    const timer = immediate ? null : setTimeout(run, PROBE_DEBOUNCE_MS)
    if (immediate) void run()
    return () => {
      if (timer !== null) clearTimeout(timer)
      // Invalidate an in-flight answer for the URL that was just replaced.
      requestCounter.current += 1
    }
  }, [url])

  return state
}
