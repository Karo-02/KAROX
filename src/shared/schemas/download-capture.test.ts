import { describe, expect, it } from 'vitest'
import {
  downloadCaptureRequestSchema,
  downloadCaptureSettledSchema,
  probeDownloadUrlRequestSchema,
  probeDownloadUrlResultSchema,
  resolveDownloadCaptureRequestSchema,
} from './download-capture'

const captureId = '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b'

describe('download capture schemas', () => {
  it('accepts a pending browser capture', () => {
    const capture = {
      captureId,
      source: 'browser',
      url: 'https://example.com/file.zip',
      referer: 'https://example.com/',
      suggestedName: 'file.zip',
      saveDir: '/downloads',
      sizeBytes: null,
      queueId: 'main',
      createdAt: 1,
    }
    expect(downloadCaptureRequestSchema.parse(capture)).toEqual(capture)
    expect(
      downloadCaptureRequestSchema.safeParse({ ...capture, captureId: 'x' })
        .success
    ).toBe(false)
    expect(
      downloadCaptureRequestSchema.safeParse({ ...capture, sizeBytes: -1 })
        .success
    ).toBe(false)
  })

  it('validates resolve requests strictly', () => {
    expect(
      resolveDownloadCaptureRequestSchema.parse({
        captureId,
        action: 'later',
        queueId: 'night',
        filename: 'renamed.zip',
        description: '',
      })
    ).toMatchObject({ action: 'later', queueId: 'night' })
    for (const invalid of [
      { captureId, action: 'skip' },
      { captureId, action: 'start', saveDir: '' },
      { captureId, action: 'start', filename: '' },
      { captureId, action: 'start', queueId: '' },
      { captureId, action: 'start', description: 'x'.repeat(4097) },
      { captureId, action: 'start', extra: 1 },
      { captureId: 'not-a-uuid', action: 'start' },
    ]) {
      expect(
        resolveDownloadCaptureRequestSchema.safeParse(invalid).success
      ).toBe(false)
    }
  })

  it('describes settled outcomes and probe results', () => {
    expect(
      downloadCaptureSettledSchema.safeParse({ captureId, outcome: 'expired' })
        .success
    ).toBe(true)
    expect(
      downloadCaptureSettledSchema.safeParse({ captureId, outcome: 'lost' })
        .success
    ).toBe(false)
    expect(probeDownloadUrlRequestSchema.safeParse({ url: '' }).success).toBe(
      false
    )
    expect(
      probeDownloadUrlRequestSchema.safeParse({ url: 'https://e/x', foo: 1 })
        .success
    ).toBe(false)
    expect(
      probeDownloadUrlResultSchema.parse({
        ok: true,
        filename: null,
        sizeBytes: 10,
        resumable: true,
      })
    ).toEqual({ ok: true, filename: null, sizeBytes: 10, resumable: true })
    expect(probeDownloadUrlResultSchema.parse({ ok: false })).toEqual({
      ok: false,
    })
  })
})
