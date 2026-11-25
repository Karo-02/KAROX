import { addTaskUrlParamsSchema } from '@shared/schemas/add-task'
import type { DownloadCaptureRequest } from '@shared/schemas/download-capture'
import { describe, expect, it } from 'vitest'
import { captureRequestToAddTaskParams } from './download-capture-add-task'

const REQUEST: DownloadCaptureRequest = {
  captureId: '00000000-0000-4000-8000-000000000001',
  source: 'browser',
  url: 'https://example.com/file.zip',
  referer: 'https://example.com/page',
  suggestedName: 'file.zip',
  saveDir: '/downloads',
  sizeBytes: 1024,
  queueId: 'main',
  pageTitle: 'Example',
  createdAt: 1,
}

describe('captureRequestToAddTaskParams', () => {
  it('maps a capture to the capture presentation of the links tab', () => {
    const params = captureRequestToAddTaskParams(REQUEST)
    expect(params).toEqual({
      mode: 'links',
      intent: 'capture',
      source: 'browser',
      captureId: REQUEST.captureId,
      url: REQUEST.url,
      filename: 'file.zip',
      saveDir: '/downloads',
      sizeBytes: 1024,
      queueId: 'main',
      referer: 'https://example.com/page',
    })
    expect(addTaskUrlParamsSchema.safeParse(params).success).toBe(true)
  })

  it('omits an unknown size, an empty name, and a missing referer', () => {
    const { referer: _referer, ...withoutReferer } = REQUEST
    const params = captureRequestToAddTaskParams({
      ...withoutReferer,
      suggestedName: ' ',
      sizeBytes: null,
    })
    expect(params).not.toHaveProperty('filename')
    expect(params).not.toHaveProperty('sizeBytes')
    expect(params).not.toHaveProperty('referer')
    expect(addTaskUrlParamsSchema.safeParse(params).success).toBe(true)
  })
})
