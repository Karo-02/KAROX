import { afterEach, describe, expect, it, vi } from 'vitest'
import { DirectResourceValidatorService } from './direct-resource-validator'
import {
  createProbeDownloadUrlHandler,
  PROBE_DOWNLOAD_URL_TIMEOUT_MS,
} from './probe-download-url'

const URL_ZIP = 'https://downloads.example/release.zip'

function serviceResponding(respond: () => Response | Promise<Response>): {
  validator: DirectResourceValidatorService
  fetchImpl: ReturnType<typeof vi.fn>
} {
  const fetchImpl = vi.fn(async () => respond())
  return {
    validator: new DirectResourceValidatorService(fetchImpl, 1_000),
    fetchImpl,
  }
}

const directRoute = () => ({ noProxy: '', userAgent: 'aria2/1.37' })

describe('createProbeDownloadUrlHandler', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reports filename, Content-Length size, and byte-range support', async () => {
    const { validator } = serviceResponding(
      () =>
        new Response(null, {
          status: 200,
          headers: {
            'content-length': '1234',
            'accept-ranges': 'bytes',
            'content-disposition': 'attachment; filename="named.zip"',
          },
        })
    )
    const probe = createProbeDownloadUrlHandler({
      validator,
      getProxyOptions: directRoute,
    })
    await expect(probe({ url: URL_ZIP })).resolves.toEqual({
      ok: true,
      filename: 'named.zip',
      sizeBytes: 1234,
      resumable: true,
    })
  })

  it('takes the size from the Content-Range complete length', async () => {
    const { validator } = serviceResponding(
      () =>
        new Response(null, {
          status: 206,
          headers: {
            'content-range': 'bytes 0-0/987654321',
            'content-length': '1',
          },
        })
    )
    const probe = createProbeDownloadUrlHandler({
      validator,
      getProxyOptions: directRoute,
    })
    await expect(probe({ url: URL_ZIP })).resolves.toEqual({
      ok: true,
      filename: 'release.zip',
      sizeBytes: 987654321,
      resumable: true,
    })
  })

  it('reports an unknown size and no resume support when the server omits them', async () => {
    const { validator } = serviceResponding(
      () =>
        new Response(null, {
          status: 200,
          headers: { 'accept-ranges': 'none' },
        })
    )
    const probe = createProbeDownloadUrlHandler({
      validator,
      getProxyOptions: directRoute,
    })
    await expect(probe({ url: URL_ZIP })).resolves.toEqual({
      ok: true,
      filename: 'release.zip',
      sizeBytes: null,
      resumable: false,
    })
  })

  it('sends the capture referer, cookie, and user agent', async () => {
    const { validator, fetchImpl } = serviceResponding(
      () => new Response(null, { status: 200 })
    )
    const probe = createProbeDownloadUrlHandler({
      validator,
      getProxyOptions: directRoute,
    })
    await probe({
      url: URL_ZIP,
      referer: 'https://example.com/page',
      cookie: 'session=1',
      userAgent: 'Browser/1.0',
    })
    const headers = (fetchImpl.mock.calls[0] as unknown[] | undefined)?.[1] as
      | { headers: Record<string, string> }
      | undefined
    expect(headers?.headers).toMatchObject({
      referer: 'https://example.com/page',
      cookie: 'session=1',
      'user-agent': 'Browser/1.0',
    })
  })

  it('fails on HTTP errors and network errors', async () => {
    const notFound = createProbeDownloadUrlHandler({
      validator: serviceResponding(() => new Response(null, { status: 404 }))
        .validator,
      getProxyOptions: directRoute,
    })
    await expect(notFound({ url: URL_ZIP })).resolves.toEqual({ ok: false })

    const broken = createProbeDownloadUrlHandler({
      validator: serviceResponding(() => {
        throw new TypeError('fetch failed')
      }).validator,
      getProxyOptions: directRoute,
    })
    await expect(broken({ url: URL_ZIP })).resolves.toEqual({ ok: false })

    const throwing = createProbeDownloadUrlHandler({
      validator: {
        probeDetails: () => Promise.reject(new Error('boom')),
      },
      getProxyOptions: directRoute,
    })
    await expect(throwing({ url: URL_ZIP })).resolves.toEqual({ ok: false })
  })

  it('fails after the timeout when the probe does not answer', async () => {
    vi.useFakeTimers()
    const probe = createProbeDownloadUrlHandler({
      validator: { probeDetails: () => new Promise(() => {}) },
      getProxyOptions: directRoute,
    })
    const result = probe({ url: URL_ZIP })
    await vi.advanceTimersByTimeAsync(PROBE_DOWNLOAD_URL_TIMEOUT_MS - 1)
    let settled = false
    void result.then(() => {
      settled = true
    })
    await Promise.resolve()
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await expect(result).resolves.toEqual({ ok: false })
  })

  it('routes through the applied proxy policy and refuses when none is applied', async () => {
    const probeDetails = vi.fn(async () => ({
      filename: 'release.zip',
      validator: null,
      contentLength: 10,
      acceptsRanges: false,
    }))
    const unapplied = createProbeDownloadUrlHandler({
      validator: { probeDetails },
      getProxyOptions: () => null,
    })
    await expect(unapplied({ url: URL_ZIP })).resolves.toEqual({ ok: false })
    expect(probeDetails).not.toHaveBeenCalled()

    const proxied = createProbeDownloadUrlHandler({
      validator: { probeDetails },
      getProxyOptions: () => ({
        proxy: 'http://proxy.local:8080',
        noProxy: 'localhost',
        userAgent: 'aria2/1.37',
      }),
    })
    await expect(proxied({ url: URL_ZIP })).resolves.toMatchObject({
      ok: true,
      sizeBytes: 10,
    })
    expect(probeDetails).toHaveBeenCalledWith(URL_ZIP, {
      proxy: 'http://proxy.local:8080',
      noProxy: 'localhost',
      userAgent: 'aria2/1.37',
    })
  })

  it('rejects invalid requests without probing', async () => {
    const probeDetails = vi.fn()
    const probe = createProbeDownloadUrlHandler({
      validator: { probeDetails },
      getProxyOptions: directRoute,
    })
    await expect(probe({})).resolves.toEqual({ ok: false })
    await expect(probe({ url: URL_ZIP, extra: 1 })).resolves.toEqual({
      ok: false,
    })
    await expect(probe('nope')).resolves.toEqual({ ok: false })
    expect(probeDetails).not.toHaveBeenCalled()
  })

  it('fails for non-http URLs', async () => {
    const probe = createProbeDownloadUrlHandler({
      validator: serviceResponding(() => new Response(null, { status: 200 }))
        .validator,
      getProxyOptions: directRoute,
    })
    await expect(probe({ url: 'ftp://files.example/a.zip' })).resolves.toEqual({
      ok: false,
    })
  })
})
