import { EventEmitter } from 'node:events'
import {
  isKaroxBusyError,
  KaroxCapabilitiesSchema,
  type KaroxLinksOfferParams,
  KaroxMethods,
  KaroxNotifications,
  makeKaroxBusyError,
} from '@karox/bridge-protocol'
import { ErrorCodes } from '@motrix/mdxp'
import type { ClientIdentity } from '@shared/protocol/bridge'
import { Events } from '@shared/protocol/events'
import { describe, expect, it, vi } from 'vitest'
import type { BridgeConnection } from './bridge-connection'
import { BridgeEventBus } from './bridge-event-bus'
import {
  attachKaroxNotifications,
  buildKaroxCapabilities,
  createKaroxSettingsSource,
  type KaroxClipboardSettings,
  type KaroxMethodDeps,
  type KaroxRequestContext,
  type KaroxSettingsSource,
  registerKaroxHandlers,
} from './karox-handlers'
import { MdxpDispatcher } from './mdxp-dispatcher'
import type { MdxpSessionContext } from './mdxp-session-context'

const BATCH_ID = '6f1c1c52-8a7e-4d6b-9a55-4c2f0e3b7a11'

function staticSettings(
  settings: KaroxClipboardSettings = {
    clipboardMonitoring: true,
    clipboardFileTypes: ['zip', 'mp4'],
  }
): KaroxSettingsSource {
  return { get: () => settings, subscribe: () => () => {} }
}

function ctxFor(identity: ClientIdentity): MdxpSessionContext {
  return {
    identity,
    startedAt: 0,
    isReady: () => true,
    markReady: () => {},
    isAuthorized: () => true,
    markAuthorized: () => {},
    pendingPair: null,
  }
}

const EXT_A = ctxFor({
  kind: 'extension',
  browser: 'chromium',
  extensionId: 'a'.repeat(32),
})
const EXT_B = ctxFor({
  kind: 'extension',
  browser: 'firefox',
  extensionId: 'b'.repeat(32),
})

function offer(offerId = 'offer-0001', items = 1) {
  return {
    offerId,
    origin: 'selection',
    items: Array.from({ length: items }, (_, i) => ({
      url: `https://example.com/${i}.zip`,
      kind: 'link',
    })),
  }
}

function setup(overrides: Partial<KaroxMethodDeps> = {}) {
  const dispatcher = new MdxpDispatcher()
  const bus = new BridgeEventBus()
  const deps: KaroxMethodDeps = {
    settings: staticSettings(),
    clipboardMonitorAvailable: true,
    bus,
    ...overrides,
  }
  registerKaroxHandlers(
    dispatcher,
    {
      appVersion: '2.0.0-test',
      runtime: 'electron',
      has: (m) => dispatcher.has(m),
    },
    deps
  )
  return { dispatcher, bus, deps }
}

describe('buildKaroxCapabilities', () => {
  const facts = (has: string[]) => ({
    appVersion: '2.0.0-test',
    runtime: 'electron' as const,
    has: (m: string) => has.includes(m),
  })

  it('reports an active monitor and the mirrored capture types', () => {
    const capabilities = buildKaroxCapabilities(facts([]), {
      settings: staticSettings(),
      clipboardMonitorAvailable: true,
    })
    expect(KaroxCapabilitiesSchema.parse(capabilities)).toEqual(capabilities)
    expect(capabilities).toEqual({
      kxp: 1,
      product: 'karox',
      appVersion: '2.0.0-test',
      runtime: 'electron',
      features: { linkOffer: false, linksAdd: false },
      clipboardMonitor: 'active',
      captureFileTypes: ['zip', 'mp4'],
      limits: { maxOfferItems: 2000, maxAddItems: 50 },
    })
  })

  it('reports off when monitoring is disabled, unavailable without a monitor', () => {
    const off = staticSettings({
      clipboardMonitoring: false,
      clipboardFileTypes: [],
    })
    expect(
      buildKaroxCapabilities(facts([]), {
        settings: off,
        clipboardMonitorAvailable: true,
      }).clipboardMonitor
    ).toBe('off')
    expect(
      buildKaroxCapabilities(facts([]), {
        settings: staticSettings(),
        clipboardMonitorAvailable: false,
      }).clipboardMonitor
    ).toBe('unavailable')
  })

  it('derives each feature flag from method registration', () => {
    expect(
      buildKaroxCapabilities(facts([KaroxMethods.LinksOffer]), {
        settings: staticSettings(),
        clipboardMonitorAvailable: true,
      }).features
    ).toEqual({ linkOffer: true, linksAdd: false })
    expect(
      buildKaroxCapabilities(facts([KaroxMethods.LinksAdd]), {
        settings: staticSettings(),
        clipboardMonitorAvailable: true,
      }).features
    ).toEqual({ linkOffer: false, linksAdd: true })
  })
})

describe('registerKaroxHandlers', () => {
  it('registers only karox/capabilities without link handlers', async () => {
    const { dispatcher } = setup()
    expect(dispatcher.has(KaroxMethods.Capabilities)).toBe(true)
    expect(dispatcher.has(KaroxMethods.LinksOffer)).toBe(false)
    expect(dispatcher.has(KaroxMethods.LinksAdd)).toBe(false)
    const result = await dispatcher.dispatch(
      KaroxMethods.Capabilities,
      undefined,
      EXT_A
    )
    expect(result).toMatchObject({
      features: { linkOffer: false, linksAdd: false },
    })
  })

  it('registers and advertises the link methods when handlers are supplied', async () => {
    const { dispatcher } = setup({
      linkOffer: async () => ({ batchId: BATCH_ID, presented: 'window' }),
      linksAdd: async () => ({ created: [], failed: 0 }),
    })
    expect(dispatcher.has(KaroxMethods.LinksOffer)).toBe(true)
    expect(dispatcher.has(KaroxMethods.LinksAdd)).toBe(true)
    await expect(
      dispatcher.dispatch(KaroxMethods.Capabilities, {}, EXT_A)
    ).resolves.toMatchObject({ features: { linkOffer: true, linksAdd: true } })
  })

  it('deduplicates an offerId per extension while pending and after success', async () => {
    const release = Promise.withResolvers<void>()
    const linkOffer = vi.fn(async () => {
      await release.promise
      return { batchId: BATCH_ID, presented: 'window' as const }
    })
    const { dispatcher } = setup({ linkOffer })
    const first = dispatcher.dispatch(KaroxMethods.LinksOffer, offer(), EXT_A)
    const retransmit = dispatcher.dispatch(
      KaroxMethods.LinksOffer,
      offer(),
      EXT_A
    )
    release.resolve()
    await expect(first).resolves.toEqual({
      batchId: BATCH_ID,
      presented: 'window',
    })
    await expect(retransmit).resolves.toEqual(await first)
    await dispatcher.dispatch(KaroxMethods.LinksOffer, offer(), EXT_A)
    expect(linkOffer).toHaveBeenCalledOnce()

    // Another extension's identical id and a new id are distinct offers.
    await dispatcher.dispatch(KaroxMethods.LinksOffer, offer(), EXT_B)
    await dispatcher.dispatch(
      KaroxMethods.LinksOffer,
      offer('offer-0002'),
      EXT_A
    )
    expect(linkOffer).toHaveBeenCalledTimes(3)
  })

  it('re-executes a retry after a busy refusal', async () => {
    const linkOffer = vi
      .fn<KaroxMethodDeps['linkOffer'] & {}>()
      .mockRejectedValueOnce(makeKaroxBusyError('too many pending batches'))
      .mockResolvedValueOnce({ batchId: BATCH_ID, presented: 'no-client' })
    const { dispatcher } = setup({ linkOffer })
    const refused = await dispatcher
      .dispatch(KaroxMethods.LinksOffer, offer(), EXT_A)
      .catch((error: unknown) => error)
    expect(isKaroxBusyError(refused)).toBe(true)
    await expect(
      dispatcher.dispatch(KaroxMethods.LinksOffer, offer(), EXT_A)
    ).resolves.toEqual({ batchId: BATCH_ID, presented: 'no-client' })
    expect(linkOffer).toHaveBeenCalledTimes(2)
  })

  it('deduplicates an addId per extension', async () => {
    const linksAdd = vi.fn(async () => ({ created: ['t1'], failed: 0 }))
    const { dispatcher } = setup({ linksAdd })
    const params = {
      addId: 'add-00001',
      items: [{ url: 'https://example.com/a.zip' }],
      action: 'later',
    }
    await dispatcher.dispatch(KaroxMethods.LinksAdd, params, EXT_A)
    await expect(
      dispatcher.dispatch(KaroxMethods.LinksAdd, params, EXT_A)
    ).resolves.toEqual({ created: ['t1'], failed: 0 })
    expect(linksAdd).toHaveBeenCalledOnce()
  })

  it('rejects an oversized offer with InvalidParams before the handler runs', async () => {
    const linkOffer = vi.fn()
    const { dispatcher } = setup({ linkOffer })
    await expect(
      dispatcher.dispatch(
        KaroxMethods.LinksOffer,
        offer('offer-0001', 2001),
        EXT_A
      )
    ).rejects.toMatchObject({ code: ErrorCodes.InvalidParams })
    expect(linkOffer).not.toHaveBeenCalled()
  })

  it('turns an invalid handler result into InternalError', async () => {
    const { dispatcher } = setup({
      linkOffer: async () =>
        ({ batchId: 'not-a-uuid', presented: 'window' }) as never,
    })
    await expect(
      dispatcher.dispatch(KaroxMethods.LinksOffer, offer(), EXT_A)
    ).rejects.toMatchObject({ code: ErrorCodes.InternalError })
  })

  it('refuses a non-extension principal', async () => {
    const linkOffer = vi.fn()
    const { dispatcher } = setup({ linkOffer })
    await expect(
      dispatcher.dispatch(
        KaroxMethods.LinksOffer,
        offer(),
        ctxFor({ kind: 'cli', id: 'local' })
      )
    ).rejects.toMatchObject({ code: ErrorCodes.PermissionDenied })
    expect(linkOffer).not.toHaveBeenCalled()
  })

  it('hands the handler a session-scoped notifySettled', async () => {
    let captured: KaroxRequestContext | null = null
    let capturedParams: KaroxLinksOfferParams | null = null
    const { dispatcher, bus } = setup({
      linkOffer: async (params, ctx) => {
        captured = ctx
        capturedParams = params
        return { batchId: BATCH_ID, presented: 'window' }
      },
    })
    const settled = vi.fn()
    bus.on('KaroxLinksSettled', settled)
    await dispatcher.dispatch(KaroxMethods.LinksOffer, offer(), EXT_A)
    const ctx = captured as KaroxRequestContext | null
    if (!ctx || !capturedParams) throw new Error('handler did not run')
    expect(ctx.sessionKey).toBe(`chromium:${'a'.repeat(32)}`)
    const params = {
      offerId: 'offer-0001',
      batchId: BATCH_ID,
      outcome: 'added' as const,
      created: 1,
      failed: 0,
    }
    ctx.notifySettled(params)
    expect(settled).toHaveBeenCalledWith({ sessionKey: ctx.sessionKey, params })
    expect(() =>
      ctx.notifySettled({ ...params, outcome: 'done' as never })
    ).toThrow(TypeError)
    expect(settled).toHaveBeenCalledOnce()
  })
})

describe('createKaroxSettingsSource', () => {
  const app = (
    clipboardMonitoring: boolean,
    clipboardFileTypes: string[],
    extra: Record<string, unknown> = {}
  ) => ({ app: { clipboardMonitoring, clipboardFileTypes, ...extra } })

  it('fires only when a mirrored clipboard setting changes', () => {
    const eventBus = new EventEmitter()
    const source = createKaroxSettingsSource({
      eventBus,
      getAppSettings: () => ({
        clipboardMonitoring: true,
        clipboardFileTypes: ['zip'],
      }),
    })
    const listener = vi.fn()
    const unsubscribe = source.subscribe(listener)
    eventBus.emit(Events.SettingsChanged, {
      old: app(true, ['zip'], { language: 'en-US' }),
      updated: app(true, ['zip'], { language: 'de' }),
    })
    expect(listener).not.toHaveBeenCalled()
    eventBus.emit(Events.SettingsChanged, {
      old: app(true, ['zip']),
      updated: app(false, ['zip']),
    })
    eventBus.emit(Events.SettingsChanged, {
      old: app(true, ['zip']),
      updated: app(true, ['zip', 'iso']),
    })
    eventBus.emit(Events.SettingsChanged, {
      old: app(true, ['zip', 'iso']),
      updated: app(true, ['iso', 'zip']),
    })
    expect(listener).toHaveBeenCalledTimes(3)
    expect(source.get()).toEqual({
      clipboardMonitoring: true,
      clipboardFileTypes: ['zip'],
    })
    unsubscribe()
    expect(eventBus.listenerCount(Events.SettingsChanged)).toBe(0)
  })
})

describe('attachKaroxNotifications', () => {
  function fakeConn(ready: boolean, authorized: boolean) {
    return {
      isReady: () => ready,
      isAuthorized: () => authorized,
      sendExtensionNotification: vi.fn(),
    }
  }

  it('fans capabilities out to ready, authorized sessions and routes settled by key', () => {
    const ready = fakeConn(true, true)
    const notReady = fakeConn(false, true)
    const revoked = fakeConn(true, false)
    const sessions = new Map<string, { conn: BridgeConnection }>([
      ['chromium:ready', { conn: ready as unknown as BridgeConnection }],
      ['chromium:not-ready', { conn: notReady as unknown as BridgeConnection }],
      ['chromium:revoked', { conn: revoked as unknown as BridgeConnection }],
    ])
    let notify: (() => void) | null = null
    const unsubscribe = vi.fn()
    const capabilities = buildKaroxCapabilities(
      { appVersion: '2', runtime: 'server', has: () => false },
      { settings: staticSettings(), clipboardMonitorAvailable: false }
    )
    const bus = new BridgeEventBus()
    const detach = attachKaroxNotifications({
      server: {
        iterSessions: () => sessions.values(),
        getSession: (key) => sessions.get(key),
        getKaroxCapabilities: () => capabilities,
      },
      bus,
      settings: {
        get: () => ({ clipboardMonitoring: true, clipboardFileTypes: [] }),
        subscribe: (listener) => {
          notify = listener
          return unsubscribe
        },
      },
    })
    const fire = notify as (() => void) | null
    if (!fire) throw new Error('settings were not subscribed')
    fire()
    expect(ready.sendExtensionNotification).toHaveBeenCalledWith(
      KaroxNotifications.CapabilitiesChanged,
      capabilities
    )
    expect(notReady.sendExtensionNotification).not.toHaveBeenCalled()
    expect(revoked.sendExtensionNotification).not.toHaveBeenCalled()

    const params = {
      offerId: 'offer-0001',
      batchId: BATCH_ID,
      outcome: 'cancelled' as const,
      created: 0,
      failed: 0,
    }
    bus.emitKaroxLinksSettled({ sessionKey: 'chromium:revoked', params })
    bus.emitKaroxLinksSettled({ sessionKey: 'chromium:gone', params })
    bus.emitKaroxLinksSettled({ sessionKey: 'chromium:ready', params })
    expect(revoked.sendExtensionNotification).not.toHaveBeenCalled()
    expect(ready.sendExtensionNotification).toHaveBeenLastCalledWith(
      KaroxNotifications.LinksSettled,
      params
    )

    detach()
    expect(unsubscribe).toHaveBeenCalledOnce()
    expect(bus.listenerCount('KaroxCapabilitiesChanged')).toBe(0)
    expect(bus.listenerCount('KaroxLinksSettled')).toBe(0)
  })
})
