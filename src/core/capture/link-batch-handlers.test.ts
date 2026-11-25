import { isKaroxBusyError } from '@karox/bridge-protocol'
import { Commands } from '@shared/protocol/commands'
import { Events } from '@shared/protocol/events'
import { Queries } from '@shared/protocol/queries'
import { describe, expect, it, vi } from 'vitest'
import { LinkBatchCoordinator } from './link-batch-coordinator'
import {
  createKaroxLinkHandlers,
  createLinkBatchHandlers,
} from './link-batch-handlers'
import { LinkBatchService } from './link-batch-service'

function setup() {
  const emit = vi.fn()
  let id = 0
  const coordinator = new LinkBatchCoordinator({
    emit,
    presenter: { present: () => 'web-dialog' },
    log: { info: vi.fn(), warn: vi.fn() },
    mintId: () => {
      id += 1
      return `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`
    },
  })
  const createTask = vi.fn(async () => ({
    outcome: 'created',
    gid: 'g',
    taskId: `t${createTask.mock.calls.length}`,
  }))
  const probeUrl = vi.fn(async () => ({ ok: false as const }))
  const service = new LinkBatchService({
    coordinator,
    createTask,
    queues: {
      getQueue: (queueId: string) =>
        (queueId === 'main'
          ? { id: 'main', config: { defaultSaveDir: null } }
          : null) as never,
      updateQueue: vi.fn(),
    },
    getDefaultSaveDir: () => '/downloads',
    resolveSaveDir: async (dir) => dir,
    getSettings: () => ({ linkTextAsDescription: false }),
    probeUrl,
    log: { info: vi.fn(), warn: vi.fn() },
  })
  const deps = { coordinator, service }
  return {
    ...createLinkBatchHandlers(deps),
    karox: createKaroxLinkHandlers(deps),
    coordinator,
    createTask,
    emit,
  }
}

const notifySettled = vi.fn()
const CTX = {
  sessionKey: 'chromium:abc',
  identity: { kind: 'extension', browser: 'chromium', extensionId: 'abc' },
  notifySettled,
} as never

describe('renderer link batch handlers', () => {
  it('offers, lists, probes and resolves a renderer batch', async () => {
    const { commands, queries, createTask, emit } = setup()
    const offered = await commands[Commands.OfferLinkBatch]?.({
      origin: 'clipboard',
      items: [
        { url: 'https://example.com/a.zip' },
        { url: 'javascript:alert(1)' },
        { url: 'magnet:?xt=urn:btih:abc' },
      ],
    })
    expect(offered).toMatchObject({ ok: true, presented: 'web-dialog' })
    const { batchId } = offered as { batchId: string }
    const pending = (await queries[Queries.ListPendingLinkBatches]?.()) as {
      items: { url: string }[]
    }[]
    expect(pending[0]?.items.map((i) => i.url)).toEqual([
      'https://example.com/a.zip',
      'magnet:?xt=urn:btih:abc',
    ])
    await expect(
      queries[Queries.ProbeLinkBatchItems]?.({ batchId, itemIds: ['0'] })
    ).resolves.toEqual([{ itemId: '0', sizeBytes: null, filename: null }])
    await expect(
      commands[Commands.ResolveLinkBatch]?.({
        batchId,
        action: 'later',
        items: [{ itemId: '0' }, { itemId: '1' }],
        queueId: 'main',
        saveMode: 'queue-default',
      })
    ).resolves.toEqual({ ok: true, created: ['t1', 't2'], failed: [] })
    expect(createTask).toHaveBeenCalledTimes(2)
    expect(emit).toHaveBeenCalledWith(Events.LinkBatchSettled, {
      batchId,
      outcome: 'added',
      created: 2,
      failed: 0,
    })
  })

  it('answers malformed requests without throwing', async () => {
    const { commands, queries } = setup()
    await expect(
      commands[Commands.ResolveLinkBatch]?.({ batchId: 'x' })
    ).resolves.toEqual({ ok: false, error: { code: 'invalid' } })
    await expect(
      commands[Commands.OfferLinkBatch]?.({
        origin: 'clipboard',
        items: [{ url: 'mailto:a@b.c' }],
      })
    ).resolves.toEqual({ ok: false, error: { code: 'invalid' } })
    await expect(
      queries[Queries.ProbeLinkBatchItems]?.({ batchId: 'x' })
    ).resolves.toEqual([])
  })

  it('reports busy to the renderer', async () => {
    const { commands } = setup()
    const offer = {
      origin: 'quick-add',
      items: [{ url: 'https://example.com/a.zip' }],
    }
    for (let i = 0; i < 4; i += 1) {
      await expect(
        commands[Commands.OfferLinkBatch]?.(offer)
      ).resolves.toMatchObject({ ok: true })
    }
    await expect(commands[Commands.OfferLinkBatch]?.(offer)).resolves.toEqual({
      ok: false,
      error: { code: 'busy' },
    })
  })
})

describe('karox link handlers', () => {
  const offer = (offerId: string) => ({
    offerId,
    origin: 'page' as const,
    items: [{ url: 'https://example.com/a.zip', kind: 'link' as const }],
  })

  it('returns immediately and notifies the extension when settled', async () => {
    notifySettled.mockClear()
    const { karox, coordinator } = setup()
    const result = await karox.linkOffer(offer('offer-0001'), CTX)
    expect(result).toEqual({
      batchId: expect.any(String),
      presented: 'web-dialog',
    })
    expect(notifySettled).not.toHaveBeenCalled()
    coordinator.cancel(result.batchId)
    expect(notifySettled).toHaveBeenCalledExactlyOnceWith({
      offerId: 'offer-0001',
      batchId: result.batchId,
      outcome: 'cancelled',
      created: 0,
      failed: 0,
    })
  })

  it('refuses saturation with the karox busy error', async () => {
    const { karox } = setup()
    for (let i = 0; i < 4; i += 1) {
      await karox.linkOffer(offer(`offer-000${i}`), CTX)
    }
    const error = await karox.linkOffer(offer('offer-0009'), CTX).then(
      () => null,
      (e: unknown) => e
    )
    expect(isKaroxBusyError(error)).toBe(true)
  })

  it('reports the rate limit as busy with a retry hint', async () => {
    const { karox, coordinator } = setup()
    for (let i = 0; i < 6; i += 1) {
      const { batchId } = await karox.linkOffer(offer(`offer-r${i}xxx`), CTX)
      coordinator.cancel(batchId)
    }
    const error = (await karox.linkOffer(offer('offer-r9xxx'), CTX).then(
      () => null,
      (e: unknown) => e
    )) as { data?: { retryAfterSec?: number } } | null
    expect(isKaroxBusyError(error)).toBe(true)
    expect(error?.data?.retryAfterSec).toBeGreaterThan(0)
  })

  it('adds links without a picker', async () => {
    const { karox, createTask } = setup()
    await expect(
      karox.linksAdd(
        {
          addId: 'add-00001',
          items: [{ url: 'https://example.com/a.zip' }],
          action: 'start',
        },
        CTX
      )
    ).resolves.toEqual({ created: ['t1'], failed: 0 })
    expect(createTask).toHaveBeenCalledOnce()
  })
})
