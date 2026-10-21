import { ErrorCodes } from '@motrix/mdxp'
import { describe, expect, it, vi } from 'vitest'
import {
  KaroxCapabilitiesStore,
  requestKaroxCapabilities,
} from '@/background/karox-capabilities'
import { type KaroxPeerState, karoxFeatures } from '@/shared/karox-protocol'

const VALID = {
  kxp: 1,
  product: 'karox',
  appVersion: '2.0.0-beta.46',
  runtime: 'server',
  features: { linkOffer: true, linksAdd: false },
  clipboardMonitor: 'unavailable',
  captureFileTypes: ['zip', 'iso'],
  limits: { maxOfferItems: 2000, maxAddItems: 50 },
}

describe('requestKaroxCapabilities', () => {
  it('sends karox/capabilities with no params and parses the reply', async () => {
    const sendRequest = vi.fn(async () => VALID)

    const state = await requestKaroxCapabilities({ sendRequest })

    expect(sendRequest).toHaveBeenCalledWith('karox/capabilities')
    expect(state.status).toBe('karox')
    if (state.status === 'karox') {
      expect(state.capabilities.runtime).toBe('server')
      expect(state.capabilities.clipboardMonitor).toBe('unavailable')
      expect(state.capabilities.captureFileTypes).toEqual(['zip', 'iso'])
    }
  })

  it('tolerates additive fields from a newer kxp revision', async () => {
    const state = await requestKaroxCapabilities({
      sendRequest: async () => ({ ...VALID, kxp: 2, futureFlag: true }),
    })
    expect(state.status).toBe('karox')
  })

  it('treats MethodNotFound as not-karox', async () => {
    const state = await requestKaroxCapabilities({
      sendRequest: async () => {
        throw Object.assign(new Error('Method not found'), {
          code: ErrorCodes.MethodNotFound,
        })
      },
    })
    expect(state).toEqual({ status: 'not-karox' })
  })

  it.each([
    ['a non-object', 'nope'],
    ['an empty object', {}],
    ['another product', { ...VALID, product: 'motrix' }],
    ['a missing kxp', { ...VALID, kxp: undefined }],
    ['an unknown runtime', { ...VALID, runtime: 'cloud' }],
  ])('maps %s to unknown', async (_label, reply) => {
    const state = await requestKaroxCapabilities({
      sendRequest: async () => reply,
    })
    expect(state.status).toBe('unknown')
  })

  it('maps other failures to unknown instead of throwing', async () => {
    const state = await requestKaroxCapabilities({
      sendRequest: async () => {
        throw Object.assign(new Error('internal'), {
          code: ErrorCodes.InternalError,
        })
      },
    })
    expect(state).toEqual({ status: 'unknown', reason: 'internal' })
  })

  it('times out a peer that never answers', async () => {
    vi.useFakeTimers()
    try {
      const pending = requestKaroxCapabilities(
        { sendRequest: () => new Promise(() => {}) },
        50
      )
      await vi.advanceTimersByTimeAsync(60)
      const state = await pending
      expect(state.status).toBe('unknown')
    } finally {
      vi.useRealTimers()
    }
  })

  it('defaults optional capability fields rather than rejecting the peer', async () => {
    const state = await requestKaroxCapabilities({
      sendRequest: async () => ({
        kxp: 1,
        product: 'karox',
        runtime: 'electron',
      }),
    })
    expect(state.status).toBe('karox')
    expect(karoxFeatures(state)).toEqual({ linkOffer: false, linksAdd: false })
  })
})

describe('karoxFeatures', () => {
  it('is all-off unless the peer is a KAROX peer', () => {
    const off = { linkOffer: false, linksAdd: false }
    expect(karoxFeatures(null)).toEqual(off)
    expect(karoxFeatures({ status: 'not-karox' })).toEqual(off)
    expect(karoxFeatures({ status: 'unknown', reason: 'x' })).toEqual(off)
  })
})

describe('KaroxCapabilitiesStore', () => {
  it('keeps one state per backend', () => {
    const store = new KaroxCapabilitiesStore()
    const a: KaroxPeerState = { status: 'not-karox' }
    const b: KaroxPeerState = { status: 'unknown', reason: 'x' }
    store.set('local', a)
    store.set('server-1', b)
    expect(store.get('local')).toBe(a)
    expect(store.get('server-1')).toBe(b)
    expect(store.get('missing')).toBeNull()
    store.delete('local')
    expect(store.get('local')).toBeNull()
  })
})
