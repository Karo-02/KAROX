import { EventEmitter } from 'node:events'
import { request as httpRequest } from 'node:http'
import {
  KaroxCapabilitiesSchema,
  KaroxErrorAppCodes,
  KaroxMethods,
  KaroxNotifications,
  makeKaroxBusyError,
} from '@karox/bridge-protocol'
import { ErrorCodes, type MdxpConnection, Notifications } from '@motrix/mdxp'
import { Events } from '@shared/protocol/events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ParameterStructures,
  RequestType,
  type ResponseError,
} from 'vscode-jsonrpc'
import {
  MBP1_TEST_INSTANCE_ID,
  type Mbp1TestWiring,
  makeFakePairing,
  makeFakeRegistry,
  makeMbp1TestWiring,
} from './__tests__/fakes'
import {
  initializeParams,
  mdxpOverChannel,
  pairAndExchange,
  reconnect,
} from './__tests__/mbp1-client'
import { BridgeEventBus } from './bridge-event-bus'
import {
  attachKaroxNotifications,
  createKaroxSettingsSource,
  type KaroxClipboardSettings,
  type KaroxLinkHandlers,
  type KaroxRequestContext,
} from './karox-handlers'
import { WebSocketBridgeServer } from './web-socket-bridge-server'

const EXTENSION_ID = 'karoxextensionidaaaaaaaaaaaaaaaa'
const ORIGIN = `chrome-extension://${EXTENSION_ID}`
const SESSION_KEY = `chromium:${EXTENSION_ID}`
const LOCAL_TOKEN = 'karox-test-local-token'
const BATCH_ID = '6f1c1c52-8a7e-4d6b-9a55-4c2f0e3b7a11'

function offer(offerId = 'offer-0001', items = 1) {
  return {
    offerId,
    origin: 'page',
    items: Array.from({ length: items }, (_, i) => ({
      url: `https://example.com/${i}.zip`,
      kind: 'link',
    })),
  }
}

const ADD = {
  addId: 'add-00001',
  items: [{ url: 'https://example.com/a.zip' }],
  action: 'start',
}

interface Harness {
  server: WebSocketBridgeServer
  port: number
  mbp1: Mbp1TestWiring
  bus: BridgeEventBus
  eventBus: EventEmitter
  setApp(next: KaroxClipboardSettings): void
}

let cleanup: Array<() => Promise<void> | void> = []

afterEach(async () => {
  for (const step of cleanup.reverse()) await step()
  cleanup = []
})

async function makeHarness(opts: {
  karox?: false | KaroxLinkHandlers
  runtime?: 'electron' | 'server'
}): Promise<Harness> {
  const mbp1 = await makeMbp1TestWiring([['chromium', EXTENSION_ID]])
  const runtime = opts.runtime ?? 'electron'
  const server = new WebSocketBridgeServer({
    pairing: makeFakePairing(),
    registry: makeFakeRegistry(),
    motrixVersion: '2.0.0-test',
    runtime,
    ffmpegAvailable: false,
    localToken: LOCAL_TOKEN,
    ...mbp1.options,
  })
  const bus = new BridgeEventBus()
  const eventBus = new EventEmitter()
  let app: KaroxClipboardSettings = {
    clipboardMonitoring: true,
    clipboardFileTypes: ['zip', 'mp4'],
  }
  const settings = createKaroxSettingsSource({
    eventBus,
    getAppSettings: () => app,
  })
  if (opts.karox !== false) {
    server.registerKaroxMethods({
      settings,
      clipboardMonitorAvailable: runtime === 'electron',
      bus,
      ...opts.karox,
    })
  }
  const port = await server.start('127.0.0.1', 0)
  cleanup.push(() => server.stop())
  if (opts.karox !== false) {
    cleanup.push(attachKaroxNotifications({ server, bus, settings }))
  }
  return {
    server,
    port,
    mbp1,
    bus,
    eventBus,
    setApp(next) {
      const old = app
      app = next
      eventBus.emit(Events.SettingsChanged, {
        old: { app: old },
        updated: { app: next },
      })
    },
  }
}

async function connect(h: Harness): Promise<{
  conn: MdxpConnection
  credential: Awaited<ReturnType<typeof pairAndExchange>>['credential']
}> {
  const paired = await pairAndExchange({
    port: h.port,
    origin: ORIGIN,
    browser: 'chromium',
    claimedExtensionId: EXTENSION_ID,
    code: () => h.mbp1.dialogs.latestCode(),
  })
  const conn = mdxpOverChannel(paired.wire, paired.channel)
  cleanup.push(() => {
    conn.dispose()
    paired.wire.ws.close()
  })
  return { conn, credential: paired.credential }
}

async function ready(conn: MdxpConnection): Promise<void> {
  await conn.sendRequest('motrix/initialize', initializeParams(EXTENSION_ID))
  conn.sendNotification(Notifications.MotrixInitialized, undefined)
  // A round trip after the notification guarantees the server processed it.
  await conn.sendRequest('system/ping', { sentAt: Date.now() })
}

function rpcError(promise: Promise<unknown>): Promise<ResponseError<unknown>> {
  return promise.then(
    () => {
      throw new Error('expected a JSON-RPC error')
    },
    (error: ResponseError<unknown>) => error
  )
}

function nextNotification(
  conn: MdxpConnection,
  method: string
): Promise<unknown> {
  return new Promise((resolve) => {
    conn.raw.onNotification(method, (params: unknown) => resolve(params))
  })
}

function postMdxp(
  port: number,
  method: string,
  params: unknown
): Promise<{ status: number; body: { error?: { code: number } } }> {
  const data = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path: '/mdxp',
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(data).toString(),
          authorization: `Bearer ${LOCAL_TOKEN}`,
        },
      },
      (res) => {
        let body = ''
        res.on('data', (chunk) => {
          body += chunk
        })
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, body: JSON.parse(body) })
        )
      }
    )
    req.on('error', reject)
    req.end(data)
  })
}

describe('karox/capabilities over the extension WebSocket', () => {
  it('advertises no link features when no link handlers are registered', async () => {
    const h = await makeHarness({})
    const { conn } = await connect(h)
    const result = await conn.raw.sendRequest(KaroxMethods.Capabilities)
    expect(KaroxCapabilitiesSchema.parse(result)).toEqual({
      kxp: 1,
      product: 'karox',
      appVersion: '2.0.0-test',
      runtime: 'electron',
      features: { linkOffer: false, linksAdd: false },
      clipboardMonitor: 'active',
      captureFileTypes: ['zip', 'mp4'],
      limits: { maxOfferItems: 2000, maxAddItems: 50 },
    })
    // Without handlers the methods are not wired at all.
    expect(
      (await rpcError(conn.raw.sendRequest(KaroxMethods.LinksOffer, offer())))
        .code
    ).toBe(ErrorCodes.MethodNotFound)
  })

  it('advertises exactly the link features whose handlers are registered', async () => {
    const h = await makeHarness({
      karox: {
        linkOffer: async () => ({ batchId: BATCH_ID, presented: 'window' }),
      },
    })
    const { conn } = await connect(h)
    await expect(
      conn.raw.sendRequest(KaroxMethods.Capabilities, {})
    ).resolves.toMatchObject({ features: { linkOffer: true, linksAdd: false } })
  })

  it('reports the server shell clipboard monitor as unavailable', async () => {
    const h = await makeHarness({ runtime: 'server' })
    const { conn } = await connect(h)
    await expect(
      conn.raw.sendRequest(KaroxMethods.Capabilities)
    ).resolves.toMatchObject({
      runtime: 'server',
      clipboardMonitor: 'unavailable',
      captureFileTypes: ['zip', 'mp4'],
    })
  })

  it('answers MethodNotFound when the KAROX surface was never registered', async () => {
    const h = await makeHarness({ karox: false })
    const { conn } = await connect(h)
    expect(
      (await rpcError(conn.raw.sendRequest(KaroxMethods.Capabilities))).code
    ).toBe(ErrorCodes.MethodNotFound)
    expect(h.server.getKaroxCapabilities()).toBeNull()
  })
})

describe('karox/* authorization and exposure', () => {
  it('denies a session whose authorization was revoked', async () => {
    const linkOffer = vi.fn()
    const linksAdd = vi.fn()
    const h = await makeHarness({ karox: { linkOffer, linksAdd } })
    const { conn } = await connect(h)
    const session = h.server.getSession(SESSION_KEY)
    if (!session) throw new Error('session missing')
    session.conn.revokeAuthorization()
    for (const [method, params] of [
      [KaroxMethods.Capabilities, undefined],
      [KaroxMethods.LinksOffer, offer()],
      [KaroxMethods.LinksAdd, ADD],
    ] as const) {
      const error = await rpcError(conn.raw.sendRequest(method, params))
      expect(error.code).toBe(ErrorCodes.PermissionDenied)
      expect(error.data).toMatchObject({ appCode: 'pair.required' })
    }
    expect(linkOffer).not.toHaveBeenCalled()
    expect(linksAdd).not.toHaveBeenCalled()
  })

  it('rejects every karox method on unary POST /mdxp, even with the local token', async () => {
    const linkOffer = vi.fn()
    const linksAdd = vi.fn()
    const h = await makeHarness({ karox: { linkOffer, linksAdd } })
    for (const [method, params] of [
      [KaroxMethods.Capabilities, {}],
      [KaroxMethods.LinksOffer, offer()],
      [KaroxMethods.LinksAdd, ADD],
    ] as const) {
      const res = await postMdxp(h.port, method, params)
      expect(res.status).toBe(404)
      expect(res.body.error?.code).toBe(ErrorCodes.CapabilityNotSupported)
    }
    expect(linkOffer).not.toHaveBeenCalled()
    expect(linksAdd).not.toHaveBeenCalled()
  })
})

describe('karox/links/* over the extension WebSocket', () => {
  it('deduplicates an offerId retransmitted on the same and on a reconnected session', async () => {
    const linkOffer = vi.fn(async () => ({
      batchId: BATCH_ID,
      presented: 'window' as const,
    }))
    const h = await makeHarness({ karox: { linkOffer } })
    const { conn, credential } = await connect(h)
    const [first, second] = await Promise.all([
      conn.raw.sendRequest(KaroxMethods.LinksOffer, offer()),
      conn.raw.sendRequest(KaroxMethods.LinksOffer, offer()),
    ])
    expect(first).toEqual({ batchId: BATCH_ID, presented: 'window' })
    expect(second).toEqual(first)

    const again = await reconnect({
      port: h.port,
      origin: ORIGIN,
      instanceId: MBP1_TEST_INSTANCE_ID,
      credential,
    })
    const conn2 = mdxpOverChannel(again.wire, again.channel)
    cleanup.push(() => {
      conn2.dispose()
      again.wire.ws.close()
    })
    await expect(
      conn2.raw.sendRequest(KaroxMethods.LinksOffer, offer())
    ).resolves.toEqual(first)
    expect(linkOffer).toHaveBeenCalledOnce()

    await conn2.raw.sendRequest(KaroxMethods.LinksOffer, offer('offer-0002'))
    expect(linkOffer).toHaveBeenCalledTimes(2)
  })

  it('enforces the payload limits with InvalidParams', async () => {
    const linkOffer = vi.fn(async () => ({
      batchId: BATCH_ID,
      presented: 'window' as const,
    }))
    const linksAdd = vi.fn(async () => ({ created: [], failed: 0 }))
    const h = await makeHarness({ karox: { linkOffer, linksAdd } })
    const { conn } = await connect(h)
    const invalid = [
      conn.raw.sendRequest(KaroxMethods.LinksOffer, offer('offer-big', 2001)),
      conn.raw.sendRequest(KaroxMethods.LinksOffer, {
        ...offer(),
        items: [{ url: 'javascript:alert(1)', kind: 'link' }],
      }),
      conn.raw.sendRequest(KaroxMethods.LinksOffer, {
        ...offer(),
        offerId: 's',
      }),
      conn.raw.sendRequest(KaroxMethods.LinksOffer),
      conn.raw.sendRequest(
        new RequestType<unknown, unknown, unknown>(
          KaroxMethods.LinksOffer,
          ParameterStructures.byPosition
        ),
        offer()
      ),
      conn.raw.sendRequest(KaroxMethods.LinksAdd, {
        ...ADD,
        items: Array.from({ length: 51 }, (_, i) => ({
          url: `https://example.com/${i}`,
        })),
      }),
    ]
    for (const pending of invalid) {
      expect((await rpcError(pending)).code).toBe(ErrorCodes.InvalidParams)
    }
    expect(linkOffer).not.toHaveBeenCalled()
    expect(linksAdd).not.toHaveBeenCalled()

    // The boundary itself is accepted.
    await expect(
      conn.raw.sendRequest(KaroxMethods.LinksOffer, offer('offer-max', 2000))
    ).resolves.toMatchObject({ batchId: BATCH_ID })
  })

  it('carries a busy refusal on the wire and re-executes the retry', async () => {
    const linkOffer = vi
      .fn<NonNullable<KaroxLinkHandlers['linkOffer']>>()
      .mockRejectedValueOnce(makeKaroxBusyError('too many pending batches', 3))
      .mockResolvedValueOnce({ batchId: BATCH_ID, presented: 'web-dialog' })
    const h = await makeHarness({ karox: { linkOffer } })
    const { conn } = await connect(h)
    const error = await rpcError(
      conn.raw.sendRequest(KaroxMethods.LinksOffer, offer())
    )
    expect(error.code).toBe(ErrorCodes.RateLimited)
    expect(error.data).toEqual({
      appCode: KaroxErrorAppCodes.Busy,
      retryable: true,
      retryAfterSec: 3,
    })
    await expect(
      conn.raw.sendRequest(KaroxMethods.LinksOffer, offer())
    ).resolves.toEqual({ batchId: BATCH_ID, presented: 'web-dialog' })
  })

  it('runs karox/links/add and deduplicates its addId', async () => {
    const linksAdd = vi.fn<NonNullable<KaroxLinkHandlers['linksAdd']>>(
      async () => ({ created: ['task-1'], failed: 0 })
    )
    const h = await makeHarness({ karox: { linksAdd } })
    const { conn } = await connect(h)
    await conn.raw.sendRequest(KaroxMethods.LinksAdd, ADD)
    await expect(
      conn.raw.sendRequest(KaroxMethods.LinksAdd, ADD)
    ).resolves.toEqual({ created: ['task-1'], failed: 0 })
    expect(linksAdd).toHaveBeenCalledOnce()
    expect(linksAdd.mock.calls[0]?.[0]).toMatchObject({
      addId: 'add-00001',
      action: 'start',
    })
  })
})

describe('karox/* notifications', () => {
  it('sends capabilitiesChanged when a clipboard setting changes', async () => {
    const h = await makeHarness({})
    const { conn } = await connect(h)
    await ready(conn)
    const changed = nextNotification(
      conn,
      KaroxNotifications.CapabilitiesChanged
    )
    h.setApp({ clipboardMonitoring: false, clipboardFileTypes: ['iso'] })
    const params = await changed
    expect(KaroxCapabilitiesSchema.parse(params)).toMatchObject({
      clipboardMonitor: 'off',
      captureFileTypes: ['iso'],
    })
  })

  it('sends links/settled to the session that made the offer', async () => {
    let offerCtx: KaroxRequestContext | null = null
    const h = await makeHarness({
      karox: {
        linkOffer: async (_params, ctx) => {
          offerCtx = ctx
          return { batchId: BATCH_ID, presented: 'window' }
        },
      },
    })
    const { conn } = await connect(h)
    await ready(conn)
    await conn.raw.sendRequest(KaroxMethods.LinksOffer, offer())
    const ctx = offerCtx as KaroxRequestContext | null
    if (!ctx) throw new Error('offer handler did not run')
    expect(ctx.sessionKey).toBe(SESSION_KEY)
    const settled = nextNotification(conn, KaroxNotifications.LinksSettled)
    const params = {
      offerId: 'offer-0001',
      batchId: BATCH_ID,
      outcome: 'added' as const,
      created: 1,
      failed: 0,
    }
    ctx.notifySettled(params)
    await expect(settled).resolves.toEqual(params)
  })
})
