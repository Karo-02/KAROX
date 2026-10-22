import { EventEmitter } from 'node:events'
import {
  MBP1_TEST_INSTANCE_ID,
  makeFakePairing,
  makeFakeRegistry,
  makeMbp1TestWiring,
} from '@core/bridge/__tests__/fakes'
import {
  initializeParams,
  mdxpOverChannel,
  pairAndExchange,
} from '@core/bridge/__tests__/mbp1-client'
import { BridgeEventBus } from '@core/bridge/bridge-event-bus'
import {
  attachKaroxNotifications,
  createKaroxSettingsSource,
} from '@core/bridge/karox-handlers'
import { WebSocketBridgeServer } from '@core/bridge/web-socket-bridge-server'
import {
  KaroxErrorAppCodes,
  KaroxMethods,
  KaroxNotifications,
} from '@karox/bridge-protocol'
import { type MdxpConnection, Notifications } from '@motrix/mdxp'
import { Commands } from '@shared/protocol/commands'
import { Events } from '@shared/protocol/events'
import type { TaskCreateRequest } from '@shared/schemas/add-task'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ResponseError } from 'vscode-jsonrpc'
import {
  createEventClientPresenter,
  createLinkBatchPresenterSlot,
  LinkBatchCoordinator,
  type LinkBatchPresenter,
} from './link-batch-coordinator'
import {
  createKaroxLinkHandlers,
  createLinkBatchHandlers,
} from './link-batch-handlers'
import { LinkBatchService } from './link-batch-service'

const EXTENSION_ID = 'karoxextensionidaaaaaaaaaaaaaaaa'
const ORIGIN = `chrome-extension://${EXTENSION_ID}`
const SECRET = 'bridge-cookie-secret'
const UA = 'Extension-UA/1.0'

let cleanup: Array<() => Promise<void> | void> = []

afterEach(async () => {
  for (const step of cleanup.reverse()) await step()
  cleanup = []
})

/**
 * The composition both shells perform: a coordinator with the shell's
 * presenter, a service over the CreateTask handler, the renderer handlers,
 * and the karox link handlers registered on a real extension WebSocket.
 */
async function compose(
  runtime: 'electron' | 'server',
  presenter: LinkBatchPresenter
) {
  const eventBus = new EventEmitter()
  const events: Array<[string, unknown]> = []
  const coordinator = new LinkBatchCoordinator({
    emit: (channel, payload) => {
      events.push([channel, payload])
      eventBus.emit(channel, payload)
    },
    presenter,
    log: { info: vi.fn(), warn: vi.fn() },
  })
  let n = 0
  const createTask = vi.fn(async (_request: TaskCreateRequest) => {
    n += 1
    return { outcome: 'created', gid: `g${n}`, taskId: `task-${n}` }
  })
  const service = new LinkBatchService({
    coordinator,
    createTask,
    queues: {
      getQueue: (id: string) =>
        (id === 'main'
          ? { id: 'main', config: { defaultSaveDir: '/main' } }
          : null) as never,
      updateQueue: vi.fn(),
    },
    getDefaultSaveDir: () => '/downloads',
    resolveSaveDir: async (dir) => dir,
    getSettings: () => ({ linkTextAsDescription: true }),
    probeUrl: async () => ({ ok: false }),
    log: { info: vi.fn(), warn: vi.fn() },
  })
  const renderer = createLinkBatchHandlers({ coordinator, service })

  const mbp1 = await makeMbp1TestWiring([['chromium', EXTENSION_ID]])
  const server = new WebSocketBridgeServer({
    pairing: makeFakePairing(),
    registry: makeFakeRegistry(),
    motrixVersion: '2.0.0-test',
    runtime,
    ffmpegAvailable: false,
    localToken: 'link-batch-test-token',
    ...mbp1.options,
  })
  expect(mbp1.options.instanceId).toBe(MBP1_TEST_INSTANCE_ID)
  const bus = new BridgeEventBus()
  const settings = createKaroxSettingsSource({
    eventBus,
    getAppSettings: () => ({
      clipboardMonitoring: true,
      clipboardFileTypes: ['zip'],
    }),
  })
  server.registerKaroxMethods({
    settings,
    clipboardMonitorAvailable: runtime === 'electron',
    bus,
    ...createKaroxLinkHandlers({ coordinator, service }),
  })
  const port = await server.start('127.0.0.1', 0)
  cleanup.push(() => server.stop())
  cleanup.push(attachKaroxNotifications({ server, bus, settings }))

  const paired = await pairAndExchange({
    port,
    origin: ORIGIN,
    browser: 'chromium',
    claimedExtensionId: EXTENSION_ID,
    code: () => mbp1.dialogs.latestCode(),
  })
  const conn: MdxpConnection = mdxpOverChannel(paired.wire, paired.channel)
  cleanup.push(() => {
    conn.dispose()
    paired.wire.ws.close()
  })
  await conn.sendRequest('motrix/initialize', initializeParams(EXTENSION_ID))
  conn.sendNotification(Notifications.MotrixInitialized, undefined)
  await conn.sendRequest('system/ping', { sentAt: Date.now() })
  return { conn, coordinator, createTask, events, renderer, server }
}

function offer(offerId: string) {
  return {
    offerId,
    origin: 'page',
    page: { url: 'https://example.com/list', title: 'List' },
    userAgent: UA,
    items: [
      { url: 'https://example.com/a.zip', kind: 'link', text: 'Alpha' },
      { url: 'https://example.com/b.zip', kind: 'link' },
    ],
    cookies: [
      {
        host: 'example.com',
        cookies: [{ name: 'sid', value: SECRET, domain: 'example.com' }],
      },
    ],
  }
}

function nextNotification(conn: MdxpConnection, method: string) {
  return new Promise<unknown>((resolve) => {
    conn.raw.onNotification(method, (params: unknown) => resolve(params))
  })
}

describe.each([
  ['electron', 'window'],
  ['server', 'web-dialog'],
] as const)('%s shell: extension offer to tasks', (runtime, presented) => {
  it('requests, resolves, creates tasks and notifies settlement', async () => {
    const presenter =
      runtime === 'electron'
        ? (() => {
            const slot = createLinkBatchPresenterSlot()
            slot.register({ show: () => {} })
            return slot
          })()
        : createEventClientPresenter(() => 1)
    const h = await compose(runtime, presenter)
    const result = (await h.conn.raw.sendRequest(
      KaroxMethods.LinksOffer,
      offer('offer-0001')
    )) as { batchId: string; presented: string }
    expect(result.presented).toBe(presented)

    const requested = h.events.find(([c]) => c === Events.LinkBatchRequested)
    expect(requested?.[1]).toMatchObject({
      batchId: result.batchId,
      origin: 'page',
      items: [{ itemId: '0' }, { itemId: '1' }],
    })
    expect(JSON.stringify(h.events)).not.toContain(SECRET)
    expect(JSON.stringify(h.events)).not.toContain(UA)

    const settled = nextNotification(h.conn, KaroxNotifications.LinksSettled)
    const resolved = await h.renderer.commands[Commands.ResolveLinkBatch]?.({
      batchId: result.batchId,
      action: 'start',
      items: [{ itemId: '0' }, { itemId: '1' }],
      queueId: 'main',
      saveMode: 'queue-default',
    })
    expect(resolved).toEqual({
      ok: true,
      created: ['task-1', 'task-2'],
      failed: [],
    })
    expect(JSON.stringify(resolved)).not.toContain(SECRET)
    expect(h.createTask.mock.calls[0]?.[0]).toMatchObject({
      type: 'http',
      uris: ['https://example.com/a.zip'],
      saveDir: '/main',
      queueId: 'main',
      start: true,
      description: 'Alpha',
      headers: [
        { name: 'User-Agent', value: UA },
        { name: 'Referer', value: 'https://example.com/list' },
        { name: 'Cookie', value: `sid=${SECRET}` },
      ],
    })
    await expect(settled).resolves.toEqual({
      offerId: 'offer-0001',
      batchId: result.batchId,
      outcome: 'added',
      created: 2,
      failed: 0,
    })
  })
})

describe('link batch admission over the wire', () => {
  it('reports a fifth pending offer as karox busy and no-client without UI', async () => {
    const h = await compose(
      'server',
      createEventClientPresenter(() => 0)
    )
    for (let i = 0; i < 4; i += 1) {
      const result = (await h.conn.raw.sendRequest(
        KaroxMethods.LinksOffer,
        offer(`offer-000${i}`)
      )) as { presented: string }
      expect(result.presented).toBe('no-client')
    }
    const error = await h.conn.raw
      .sendRequest(KaroxMethods.LinksOffer, offer('offer-0009'))
      .then(
        () => null,
        (e: ResponseError<{ appCode?: string }>) => e
      )
    expect(error?.data?.appCode).toBe(KaroxErrorAppCodes.Busy)

    // Bridge shutdown cancels the extension's batches before the stop.
    const settled = nextNotification(h.conn, KaroxNotifications.LinksSettled)
    h.coordinator.cancelAll({ source: 'extension' })
    await expect(settled).resolves.toMatchObject({ outcome: 'cancelled' })
    expect(h.coordinator.listPending()).toEqual([])
  })

  it('adds links directly through karox/links/add', async () => {
    const h = await compose(
      'server',
      createEventClientPresenter(() => 1)
    )
    await expect(
      h.conn.raw.sendRequest(KaroxMethods.LinksAdd, {
        addId: 'add-00001',
        items: [{ url: 'https://example.com/a.zip', text: 'A' }],
        action: 'later',
      })
    ).resolves.toEqual({ created: ['task-1'], failed: 0 })
    expect(h.createTask.mock.calls[0]?.[0]).toMatchObject({
      queueId: 'main',
      start: false,
      saveDir: '/main',
    })
  })
})
