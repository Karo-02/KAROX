import { ErrorCodes } from '@motrix/mdxp'
import { describe, expect, it } from 'vitest'
import type { ZodType } from 'zod'
import {
  isKaroxBusyError,
  isKaroxLinkUrl,
  KAROX_BUSY_ERROR_CODE,
  KAROX_PRODUCT,
  KaroxCapabilitiesChangedParamsSchema,
  KaroxCapabilitiesParamsSchema,
  KaroxCapabilitiesSchema,
  KaroxErrorAppCodes,
  KaroxLimits,
  KaroxLinksAddParamsSchema,
  KaroxLinksAddResultSchema,
  KaroxLinksOfferParamsSchema,
  KaroxLinksOfferResultSchema,
  KaroxLinksSettledParamsSchema,
  KaroxMethods,
  KaroxNotifications,
  KXP_VERSION,
  makeKaroxBusyError,
} from './index'
import { KaroxSchemaVectors, type KaroxVectorSchemaName } from './test-vectors'

const SCHEMAS: Record<KaroxVectorSchemaName, ZodType> = {
  capabilitiesParams: KaroxCapabilitiesParamsSchema,
  capabilities: KaroxCapabilitiesSchema,
  linksOfferParams: KaroxLinksOfferParamsSchema,
  linksOfferResult: KaroxLinksOfferResultSchema,
  linksSettledParams: KaroxLinksSettledParamsSchema,
  linksAddParams: KaroxLinksAddParamsSchema,
  linksAddResult: KaroxLinksAddResultSchema,
}

describe('karox/* schema vectors', () => {
  for (const [name, schema] of Object.entries(SCHEMAS)) {
    const vectors = KaroxSchemaVectors[name as KaroxVectorSchemaName]
    describe(name, () => {
      it.each(vectors.valid.map((v) => [v.name, v.value] as const))(
        'accepts %s',
        (_label, value) => {
          const parsed = schema.safeParse(value)
          expect(parsed.error?.issues).toBeUndefined()
          expect(parsed.success).toBe(true)
        }
      )
      it.each(vectors.invalid.map((v) => [v.name, v.value] as const))(
        'rejects %s',
        (_label, value) => {
          expect(schema.safeParse(value).success).toBe(false)
        }
      )
    })
  }

  it('covers every method and notification payload', () => {
    expect(Object.keys(KaroxSchemaVectors).sort()).toEqual(
      Object.keys(SCHEMAS).sort()
    )
    for (const set of Object.values(KaroxSchemaVectors)) {
      expect(set.valid.length).toBeGreaterThan(0)
      expect(set.invalid.length).toBeGreaterThan(0)
    }
  })
})

describe('karox/* protocol constants', () => {
  it('pins the wire names in the karox/ namespace', () => {
    expect(KaroxMethods).toEqual({
      Capabilities: 'karox/capabilities',
      LinksOffer: 'karox/links/offer',
      LinksAdd: 'karox/links/add',
    })
    expect(KaroxNotifications).toEqual({
      CapabilitiesChanged: 'karox/capabilitiesChanged',
      LinksSettled: 'karox/links/settled',
    })
    expect(KXP_VERSION).toBe(1)
    expect(KAROX_PRODUCT).toBe('karox')
  })

  it('pins the payload limits', () => {
    expect(KaroxLimits.maxOfferItems).toBe(2000)
    expect(KaroxLimits.maxAddItems).toBe(50)
    expect(KaroxLimits.maxUrlBytes).toBe(8192)
    expect(KaroxLimits.maxTextLength).toBe(1024)
    expect(KaroxLimits.maxCookieHosts).toBe(64)
    expect([KaroxLimits.minIdLength, KaroxLimits.maxIdLength]).toEqual([8, 128])
  })

  it('carries the full capabilities in capabilitiesChanged', () => {
    expect(KaroxCapabilitiesChangedParamsSchema).toBe(KaroxCapabilitiesSchema)
  })
})

describe('isKaroxLinkUrl', () => {
  it.each([
    'http://example.com/a',
    'HTTPS://EXAMPLE.COM/A',
    'ftp://example.com/a',
    'MAGNET:?xt=urn:btih:abc',
    'magnet:?dn=x&xt=urn:btih:abc',
  ])('accepts %s', (url) => {
    expect(isKaroxLinkUrl(url)).toBe(true)
  })

  it.each([
    'https://',
    'gopher://example.com/',
    'mailto:a@example.com',
    'magnet:xt=urn:btih:abc',
    'magnet:?xt=urn:btih:abc def',
    'https://example.com/\u0085',
    'https://example.com/\t',
  ])('rejects %s', (url) => {
    expect(isKaroxLinkUrl(url)).toBe(false)
  })

  it('applies the byte limit to magnet links too', () => {
    const prefix = 'magnet:?xt=urn:btih:'
    expect(
      isKaroxLinkUrl(
        prefix + 'a'.repeat(KaroxLimits.maxUrlBytes - prefix.length)
      )
    ).toBe(true)
    expect(
      isKaroxLinkUrl(
        prefix + 'a'.repeat(KaroxLimits.maxUrlBytes - prefix.length + 1)
      )
    ).toBe(false)
  })
})

describe('busy error', () => {
  it('uses MDXP RateLimited with the karox.busy app code', () => {
    expect(KAROX_BUSY_ERROR_CODE).toBe(ErrorCodes.RateLimited)
    expect(makeKaroxBusyError('too many pending batches', 5)).toEqual({
      code: ErrorCodes.RateLimited,
      message: 'too many pending batches',
      data: {
        appCode: KaroxErrorAppCodes.Busy,
        retryable: true,
        retryAfterSec: 5,
      },
    })
    expect(makeKaroxBusyError().data).not.toHaveProperty('retryAfterSec')
  })

  it('recognizes only a busy refusal', () => {
    expect(isKaroxBusyError(makeKaroxBusyError())).toBe(true)
    expect(isKaroxBusyError({ code: ErrorCodes.RateLimited })).toBe(false)
    expect(
      isKaroxBusyError({
        code: ErrorCodes.InternalError,
        data: { appCode: KaroxErrorAppCodes.Busy },
      })
    ).toBe(false)
    expect(isKaroxBusyError(null)).toBe(false)
    expect(isKaroxBusyError('busy')).toBe(false)
  })
})
