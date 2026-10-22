import { Events } from '@shared/protocol/events'
import {
  linkBatchRequestSchema,
  linkBatchSettledSchema,
} from '@shared/schemas/link-batch'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createEventClientPresenter,
  createLinkBatchPresenterSlot,
  LINK_BATCH_TIMEOUT_MS,
  LinkBatchCoordinator,
  type LinkBatchCoordinatorDeps,
  type LinkBatchOffer,
} from './link-batch-coordinator'

const SECRET_COOKIE = 'cookie-secret-value-123'
const SECRET_UA = 'Secret-Agent/9.9'

let counter = 0
function mintId() {
  counter += 1
  return `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`
}

function makeOffer(overrides: Partial<LinkBatchOffer> = {}): LinkBatchOffer {
  return {
    origin: 'page',
    page: { url: 'https://example.com/page#frag', title: 'Page' },
    items: [
      { url: 'https://example.com/a.zip', kind: 'link', text: 'A' },
      { url: 'https://example.com/a.zip#again', kind: 'link' },
      { url: 'https://example.com/pic.png', kind: 'image', onPageImage: true },
      { url: 'https://cdn.example.com/b.zip', kind: 'link', noReferrer: true },
    ],
    userAgent: SECRET_UA,
    cookies: [
      {
        host: 'example.com',
        cookies: [
          {
            name: 'sid',
            value: SECRET_COOKIE,
            domain: 'example.com',
            path: '/',
            secure: false,
          },
        ],
      },
    ],
    ...overrides,
  }
}

function setup(overrides: Partial<LinkBatchCoordinatorDeps> = {}) {
  const emit = vi.fn()
  const log = { info: vi.fn(), warn: vi.fn() }
  const present = vi.fn(() => 'window' as const)
  const coordinator = new LinkBatchCoordinator({
    emit,
    presenter: { present },
    log,
    mintId,
    ...overrides,
  })
  const settledEvents = () =>
    emit.mock.calls
      .filter(([channel]) => channel === Events.LinkBatchSettled)
      .map(([, payload]) => payload)
  return { coordinator, emit, log, present, settledEvents }
}

const EXT = (
  sessionKey = 'chromium:ext',
  onSettled: (settled: unknown) => void = vi.fn()
) => ({
  kind: 'extension' as const,
  sessionKey,
  onSettled,
})

afterEach(() => {
  vi.useRealTimers()
})

describe('LinkBatchCoordinator.offer', () => {
  it('publishes the renderer view and presents it', () => {
    const { coordinator, emit, present } = setup({ now: () => 1000 })
    const result = coordinator.offer(makeOffer(), EXT())
    if (!result.ok) throw new Error('offer refused')
    expect(result.presented).toBe('window')
    const [channel, payload] = emit.mock.calls[0] ?? []
    expect(channel).toBe(Events.LinkBatchRequested)
    const request = linkBatchRequestSchema.parse(payload)
    expect(request).toEqual(payload)
    expect(request).toMatchObject({
      batchId: result.batchId,
      origin: 'page',
      page: { url: 'https://example.com/page#frag', title: 'Page' },
      createdAt: 1000,
      expiresAt: 1000 + LINK_BATCH_TIMEOUT_MS,
    })
    expect(request.items.map((i) => [i.itemId, i.duplicateOf])).toEqual([
      ['0', undefined],
      ['1', '0'],
      ['2', undefined],
      ['3', undefined],
    ])
    expect(request.items[2]).toMatchObject({
      kind: 'image',
      onPageImage: true,
      category: 'images',
      filename: 'pic.png',
    })
    expect(present).toHaveBeenCalledWith(request)
    expect(coordinator.listPending()).toEqual([request])
  })

  it('keeps cookies, the user agent and the referer private', () => {
    const { coordinator, emit, log, present } = setup()
    const result = coordinator.offer(makeOffer(), EXT())
    if (!result.ok) throw new Error('offer refused')
    coordinator.cancel(result.batchId)
    const published = JSON.stringify([
      emit.mock.calls,
      log.info.mock.calls,
      log.warn.mock.calls,
      present.mock.calls,
      coordinator.listPending(),
    ])
    expect(published).not.toContain(SECRET_COOKIE)
    expect(published).not.toContain(SECRET_UA)
    expect(published).not.toContain('"sid"')
    const view = coordinator.peek(result.batchId)
    expect(view).toBeNull()
  })

  it('stores the referer without the fragment and per-item noReferrer', () => {
    const { coordinator } = setup()
    const result = coordinator.offer(makeOffer(), EXT())
    if (!result.ok) throw new Error('offer refused')
    const view = coordinator.peek(result.batchId)
    expect(view?.context).toMatchObject({
      referer: 'https://example.com/page',
      userAgent: SECRET_UA,
    })
    expect(view?.item('3')?.noReferrer).toBe(true)
    expect(view?.item('0')).toEqual({
      itemId: '0',
      url: 'https://example.com/a.zip',
      text: 'A',
      noReferrer: false,
    })
  })

  it('rejects links that violate the shared schema without publishing', () => {
    const { coordinator, emit } = setup()
    expect(() =>
      coordinator.offer(makeOffer({ items: [] }), { kind: 'renderer' })
    ).toThrow()
    expect(emit).not.toHaveBeenCalled()
    expect(coordinator.listPending()).toEqual([])
  })

  it('reports no-client when presentation throws but keeps the batch', () => {
    const { coordinator, log } = setup({
      presenter: {
        present: () => {
          throw new Error('window failed')
        },
      },
    })
    const result = coordinator.offer(makeOffer(), { kind: 'renderer' })
    expect(result).toMatchObject({ ok: true, presented: 'no-client' })
    expect(coordinator.listPending()).toHaveLength(1)
    expect(log.warn).toHaveBeenCalled()
  })
})

describe('LinkBatchCoordinator admission', () => {
  it('refuses a fifth pending batch as busy, from any source', () => {
    const { coordinator, emit } = setup()
    for (let i = 0; i < 4; i += 1) {
      expect(coordinator.offer(makeOffer(), EXT(`s${i}`)).ok).toBe(true)
    }
    expect(coordinator.offer(makeOffer(), EXT('s9'))).toEqual({
      ok: false,
      reason: 'busy',
    })
    expect(coordinator.offer(makeOffer(), { kind: 'renderer' })).toEqual({
      ok: false,
      reason: 'busy',
    })
    expect(
      emit.mock.calls.filter(([c]) => c === Events.LinkBatchRequested)
    ).toHaveLength(4)
    const first = coordinator.listPending()[0]
    if (!first) throw new Error('no batch')
    coordinator.cancel(first.batchId)
    expect(coordinator.offer(makeOffer(), { kind: 'renderer' }).ok).toBe(true)
  })

  it('rate-limits each extension session to six offers a minute', () => {
    let now = 0
    const { coordinator } = setup({ now: () => now, maxPending: 100 })
    for (let i = 0; i < 6; i += 1) {
      now += 1000
      expect(coordinator.offer(makeOffer(), EXT('a')).ok).toBe(true)
    }
    now += 1000
    expect(coordinator.offer(makeOffer(), EXT('a'))).toEqual({
      ok: false,
      reason: 'rate-limited',
      retryAfterMs: 54_000,
    })
    // Another session and renderer offers are unaffected.
    expect(coordinator.offer(makeOffer(), EXT('b')).ok).toBe(true)
    expect(coordinator.offer(makeOffer(), { kind: 'renderer' }).ok).toBe(true)
    now = 61_001
    expect(coordinator.offer(makeOffer(), EXT('a')).ok).toBe(true)
  })
})

describe('LinkBatchCoordinator settlement', () => {
  it('settles a cancelled batch exactly once', () => {
    const { coordinator, settledEvents } = setup()
    const onSettled = vi.fn()
    const result = coordinator.offer(makeOffer(), EXT('a', onSettled))
    if (!result.ok) throw new Error('offer refused')
    expect(coordinator.cancel(result.batchId)).toBe(true)
    expect(coordinator.cancel(result.batchId)).toBe(false)
    expect(coordinator.claim(result.batchId)).toBeNull()
    const settled = {
      batchId: result.batchId,
      outcome: 'cancelled',
      created: 0,
      failed: 0,
    }
    expect(settledEvents()).toEqual([settled])
    expect(linkBatchSettledSchema.parse(settled)).toEqual(settled)
    expect(onSettled).toHaveBeenCalledExactlyOnceWith(settled)
  })

  it('expires after fifteen minutes as a cancel', () => {
    vi.useFakeTimers()
    const { coordinator, settledEvents } = setup()
    const onSettled = vi.fn()
    const result = coordinator.offer(makeOffer(), EXT('a', onSettled))
    if (!result.ok) throw new Error('offer refused')
    vi.advanceTimersByTime(LINK_BATCH_TIMEOUT_MS - 1)
    expect(coordinator.listPending()).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(coordinator.listPending()).toEqual([])
    expect(settledEvents()).toEqual([
      { batchId: result.batchId, outcome: 'expired', created: 0, failed: 0 },
    ])
    expect(onSettled).toHaveBeenCalledOnce()
    expect(coordinator.cancel(result.batchId)).toBe(false)
  })

  it('a claimed batch no longer expires and settles once as added', () => {
    vi.useFakeTimers()
    const { coordinator, settledEvents } = setup()
    const onSettled = vi.fn()
    const result = coordinator.offer(makeOffer(), EXT('a', onSettled))
    if (!result.ok) throw new Error('offer refused')
    const claimed = coordinator.claim(result.batchId)
    if (!claimed) throw new Error('claim failed')
    expect(coordinator.claim(result.batchId)).toBeNull()
    expect(coordinator.cancel(result.batchId)).toBe(false)
    vi.advanceTimersByTime(LINK_BATCH_TIMEOUT_MS * 2)
    coordinator.cancelAll()
    expect(settledEvents()).toEqual([])
    claimed.settle('added', { created: 2, failed: 1 })
    claimed.settle('added', { created: 9, failed: 9 })
    expect(settledEvents()).toEqual([
      { batchId: result.batchId, outcome: 'added', created: 2, failed: 1 },
    ])
    expect(onSettled).toHaveBeenCalledOnce()
  })

  it('cancels only extension batches on bridge stop, all on shutdown', () => {
    const { coordinator, settledEvents } = setup()
    const ext = coordinator.offer(makeOffer(), EXT())
    const own = coordinator.offer(makeOffer(), { kind: 'renderer' })
    if (!ext.ok || !own.ok) throw new Error('offer refused')
    coordinator.cancelAll({ source: 'extension' })
    expect(coordinator.listPending().map((b) => b.batchId)).toEqual([
      own.batchId,
    ])
    coordinator.cancelAll()
    expect(coordinator.listPending()).toEqual([])
    expect(
      settledEvents().map((s) => [
        (s as { batchId: string }).batchId,
        (s as { outcome: string }).outcome,
      ])
    ).toEqual([
      [ext.batchId, 'cancelled'],
      [own.batchId, 'cancelled'],
    ])
  })

  it('survives a throwing settled notification', () => {
    const { coordinator, log, settledEvents } = setup()
    const result = coordinator.offer(
      makeOffer(),
      EXT('a', () => {
        throw new TypeError('bad payload')
      })
    )
    if (!result.ok) throw new Error('offer refused')
    expect(coordinator.cancel(result.batchId)).toBe(true)
    expect(settledEvents()).toHaveLength(1)
    expect(log.warn).toHaveBeenCalledOnce()
  })
})

describe('presenters', () => {
  it('reports window only while a picker window presenter is registered', () => {
    const slot = createLinkBatchPresenterSlot()
    const batch = { batchId: 'x' } as never
    expect(slot.present(batch)).toBe('no-client')
    const show = vi.fn()
    const unregister = slot.register({ show })
    expect(slot.present(batch)).toBe('window')
    expect(show).toHaveBeenCalledWith(batch)
    unregister()
    expect(slot.present(batch)).toBe('no-client')
  })

  it('reports web-dialog only with a connected event client', () => {
    let clients = 0
    const presenter = createEventClientPresenter(() => clients)
    expect(presenter.present({} as never)).toBe('no-client')
    clients = 2
    expect(presenter.present({} as never)).toBe('web-dialog')
  })
})
