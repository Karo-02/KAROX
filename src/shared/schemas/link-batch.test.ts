import { describe, expect, it } from 'vitest'
import {
  appSettingsInputSchema,
  appSettingsSchema,
  DEFAULT_APP_SETTINGS,
} from './app-settings'
import {
  linkBatchRequestSchema,
  linkBatchSettledSchema,
  offerLinkBatchRequestSchema,
  probeLinkBatchItemsRequestSchema,
  resolveLinkBatchRequestSchema,
  resolveLinkBatchResultSchema,
} from './link-batch'

const BATCH_ID = '6f1c1c52-8a7e-4d6b-9a55-4c2f0e3b7a11'

const ITEM = {
  itemId: '0',
  url: 'https://example.com/a.zip',
  kind: 'link',
  filename: 'a.zip',
  extension: 'zip',
  category: 'compressed',
  isWebPage: false,
}

describe('linkBatchRequestSchema', () => {
  it('accepts a renderer view and strips private fields', () => {
    const parsed = linkBatchRequestSchema.parse({
      batchId: BATCH_ID,
      origin: 'page',
      page: { url: 'https://example.com/', title: 'Example' },
      createdAt: 1,
      expiresAt: 2,
      items: [{ ...ITEM, duplicateOf: undefined }],
      cookies: [{ host: 'example.com', cookies: [] }],
      userAgent: 'UA',
    })
    expect(parsed).not.toHaveProperty('cookies')
    expect(parsed).not.toHaveProperty('userAgent')
    expect(parsed.items[0]).toEqual(ITEM)
  })

  it('rejects an empty batch and unknown categories', () => {
    const base = {
      batchId: BATCH_ID,
      origin: 'page',
      createdAt: 1,
      expiresAt: 2,
    }
    expect(
      linkBatchRequestSchema.safeParse({ ...base, items: [] }).success
    ).toBe(false)
    expect(
      linkBatchRequestSchema.safeParse({
        ...base,
        items: [{ ...ITEM, category: 'Video' }],
      }).success
    ).toBe(false)
  })
})

describe('resolveLinkBatchRequestSchema', () => {
  const commit = {
    batchId: BATCH_ID,
    action: 'start',
    items: [{ itemId: '0', filename: 'x.zip', description: 'd' }],
    queueId: 'main',
    saveMode: 'queue-default',
  }

  it('accepts a bare cancel', () => {
    expect(
      resolveLinkBatchRequestSchema.parse({
        batchId: BATCH_ID,
        action: 'cancel',
      })
    ).toEqual({ batchId: BATCH_ID, action: 'cancel' })
  })

  it('accepts start and later commits', () => {
    expect(resolveLinkBatchRequestSchema.safeParse(commit).success).toBe(true)
    expect(
      resolveLinkBatchRequestSchema.safeParse({
        ...commit,
        action: 'later',
        saveMode: 'directory',
        saveDir: '/data',
        rememberQueueDir: true,
      }).success
    ).toBe(true)
  })

  it.each([
    ['no items', { items: [] }],
    ['no queue', { queueId: undefined }],
    ['directory without saveDir', { saveMode: 'directory' }],
    ['unknown field', { cookies: 'a=b' }],
    ['blank filename', { items: [{ itemId: '0', filename: '  ' }] }],
    ['bad action', { action: 'add' }],
  ])('rejects %s', (_label, patch) => {
    expect(
      resolveLinkBatchRequestSchema.safeParse({ ...commit, ...patch }).success
    ).toBe(false)
  })

  it('describes results and settlement', () => {
    expect(
      resolveLinkBatchResultSchema.safeParse({
        ok: true,
        created: ['t1'],
        failed: [{ itemId: '1', reason: 'invalidSource' }],
      }).success
    ).toBe(true)
    expect(
      resolveLinkBatchResultSchema.safeParse({
        ok: false,
        error: { code: 'directoryUnavailable' },
      }).success
    ).toBe(true)
    expect(
      linkBatchSettledSchema.safeParse({
        batchId: BATCH_ID,
        outcome: 'expired',
        created: 0,
        failed: 0,
      }).success
    ).toBe(true)
  })
})

describe('offer and probe requests', () => {
  it('limits renderer offers to clipboard and quick-add without headers', () => {
    expect(
      offerLinkBatchRequestSchema.parse({
        origin: 'clipboard',
        items: [{ url: 'https://example.com/a.zip' }],
      }).items[0]?.kind
    ).toBe('link')
    expect(
      offerLinkBatchRequestSchema.safeParse({
        origin: 'page',
        items: [{ url: 'https://example.com/a.zip' }],
      }).success
    ).toBe(false)
    expect(
      offerLinkBatchRequestSchema.safeParse({
        origin: 'clipboard',
        items: [{ url: 'https://example.com/a.zip' }],
        cookies: [],
      }).success
    ).toBe(false)
  })

  it('bounds probe requests', () => {
    expect(
      probeLinkBatchItemsRequestSchema.safeParse({
        batchId: BATCH_ID,
        itemIds: Array.from({ length: 201 }, (_, i) => String(i)),
      }).success
    ).toBe(false)
    expect(
      probeLinkBatchItemsRequestSchema.safeParse({
        batchId: BATCH_ID,
        itemIds: ['0'],
      }).success
    ).toBe(true)
  })
})

describe('app.linkPicker settings', () => {
  it('defaults the picker filters and folder mode', () => {
    expect(DEFAULT_APP_SETTINGS.linkPicker).toEqual({
      hideHtml: true,
      hideImages: false,
      hideDuplicates: true,
      linkTextAsDescription: false,
      saveMode: 'queue-default',
    })
  })

  it('recovers invalid persisted values field by field', () => {
    expect(appSettingsSchema.parse({ linkPicker: null }).linkPicker).toEqual(
      DEFAULT_APP_SETTINGS.linkPicker
    )
    expect(
      appSettingsSchema.parse({
        linkPicker: { hideHtml: false, saveMode: 'nowhere' },
      }).linkPicker
    ).toEqual({ ...DEFAULT_APP_SETTINGS.linkPicker, hideHtml: false })
  })

  it('validates writes strictly', () => {
    const valid = { ...DEFAULT_APP_SETTINGS.linkPicker, saveMode: 'directory' }
    expect(
      appSettingsInputSchema.partial().safeParse({ linkPicker: valid }).success
    ).toBe(true)
    expect(
      appSettingsInputSchema
        .partial()
        .safeParse({ linkPicker: { ...valid, hideHtml: 'yes' } }).success
    ).toBe(false)
  })
})
