import { Events } from '@shared/protocol/events'
import type { TaskCreateRequest } from '@shared/schemas/add-task'
import type { ProbeDownloadUrlRequest } from '@shared/schemas/download-capture'
import { describe, expect, it, vi } from 'vitest'
import {
  type LinkBatchCookie,
  LinkBatchCoordinator,
  type LinkBatchHostCookies,
  type LinkBatchOffer,
} from './link-batch-coordinator'
import {
  LINK_BATCH_PROBE_CONCURRENCY,
  LinkBatchService,
  type LinkBatchServiceDeps,
  selectCookiesForUrl,
} from './link-batch-service'

const SECRET = 'very-secret-session'
const UA = 'Mozilla/5.0 Test'

function cookie(overrides: Partial<LinkBatchCookie>): LinkBatchCookie {
  return {
    name: 'sid',
    value: SECRET,
    domain: 'example.com',
    path: '/',
    secure: false,
    ...overrides,
  }
}

const JAR: LinkBatchHostCookies[] = [
  {
    host: 'example.com',
    cookies: [
      cookie({}),
      cookie({ name: 'wide', value: 'w', domain: '.example.com' }),
      cookie({ name: 'deep', value: 'd', path: '/files' }),
      cookie({ name: 'tls', value: 's', secure: true }),
    ],
  },
  { host: 'other.org', cookies: [cookie({ name: 'o', domain: 'other.org' })] },
]

const OFFER: LinkBatchOffer = {
  origin: 'page',
  page: { url: 'https://example.com/list.html', title: 'List' },
  items: [
    { url: 'https://example.com/files/a.zip', kind: 'link', text: 'Alpha' },
    { url: 'http://cdn.example.com/b.zip', kind: 'link', noReferrer: true },
    { url: 'magnet:?xt=urn:btih:abcdef&dn=c', kind: 'link', text: 'Gamma' },
    { url: 'ftp://ftp.example.com/d.iso', kind: 'link' },
  ],
  userAgent: UA,
  cookies: JAR,
}

let ids = 0
function setup(overrides: Partial<LinkBatchServiceDeps> = {}) {
  const emit = vi.fn()
  const coordinator = new LinkBatchCoordinator({
    emit,
    presenter: { present: () => 'window' },
    log: { info: vi.fn(), warn: vi.fn() },
    mintId: () => {
      ids += 1
      return `00000000-0000-4000-8000-${String(ids).padStart(12, '0')}`
    },
  })
  let next = 0
  const createTask = vi.fn(async (_request: TaskCreateRequest) => {
    next += 1
    return { outcome: 'created', gid: `g${next}`, taskId: `t${next}` }
  })
  const queues = new Map([
    ['main', { id: 'main', config: { defaultSaveDir: null } }],
    ['night', { id: 'night', config: { defaultSaveDir: '/night' } }],
  ])
  const updateQueue = vi.fn(async () => ({
    ok: true as const,
    value: undefined,
  }))
  const log = { info: vi.fn(), warn: vi.fn() }
  const probeUrl = vi.fn(async (_request: ProbeDownloadUrlRequest) => ({
    ok: true as const,
    filename: 'server.zip',
    sizeBytes: 42,
    resumable: true,
  }))
  const settings = { linkTextAsDescription: false }
  const service = new LinkBatchService({
    coordinator,
    createTask,
    queues: {
      getQueue: (id: string) => (queues.get(id) ?? null) as never,
      updateQueue,
    },
    getDefaultSaveDir: () => '/downloads',
    resolveSaveDir: async (dir) => {
      if (dir.startsWith('/bad')) throw new Error('outside root')
      return `${dir}/canonical`
    },
    getSettings: () => settings,
    probeUrl,
    log,
    ...overrides,
  })
  const offer = () => {
    const result = coordinator.offer(OFFER, {
      kind: 'extension',
      sessionKey: 'chromium:x',
    })
    if (!result.ok) throw new Error('offer refused')
    return result.batchId
  }
  const settled = () =>
    emit.mock.calls
      .filter(([c]) => c === Events.LinkBatchSettled)
      .map(([, p]) => p)
  return {
    coordinator,
    service,
    createTask,
    updateQueue,
    probeUrl,
    log,
    settings,
    offer,
    settled,
  }
}

const ALL = ['0', '1', '2', '3'].map((itemId) => ({ itemId }))

function headersOf(request: TaskCreateRequest | undefined) {
  if (request?.type !== 'http') return null
  return Object.fromEntries(
    (request.headers ?? []).map((h) => [h.name, h.value])
  )
}

describe('selectCookiesForUrl', () => {
  it('matches domain, path and secure attributes, longest path first', () => {
    const names = (url: string) =>
      selectCookiesForUrl(JAR, url).map((c) => c.name)
    expect(names('https://example.com/files/x')).toEqual([
      'deep',
      'sid',
      'wide',
      'tls',
    ])
    expect(names('http://example.com/filesystem')).toEqual(['sid', 'wide'])
    expect(names('http://cdn.example.com/x')).toEqual(['wide'])
    expect(names('https://notexample.com/')).toEqual([])
    expect(names('ftp://example.com/x')).toEqual([])
    expect(names('https://other.org/')).toEqual(['o'])
  })

  it('drops cookies that would break the header', () => {
    const jar = [
      {
        host: 'e.com',
        cookies: [
          cookie({ domain: 'e.com', name: 'a;b' }),
          cookie({ domain: 'e.com', name: 'ok', value: 'x\r\nInjected: 1' }),
          cookie({ domain: 'e.com', name: 'fine', value: 'v' }),
        ],
      },
    ]
    expect(
      selectCookiesForUrl(jar, 'https://e.com/').map((c) => c.name)
    ).toEqual(['fine'])
  })
})

describe('LinkBatchService.resolve', () => {
  it('creates started tasks in the chosen queue with per-item headers', async () => {
    const { service, createTask, offer, settled } = setup()
    const batchId = offer()
    const result = await service.resolve({
      batchId,
      action: 'start',
      items: ALL,
      queueId: 'night',
      saveMode: 'queue-default',
    })
    expect(result).toEqual({
      ok: true,
      created: ['t1', 't2', 't3', 't4'],
      failed: [],
    })
    const requests = createTask.mock.calls.map(([r]) => r)
    for (const request of requests) {
      expect(request).toMatchObject({
        saveDir: '/night',
        queueId: 'night',
        start: true,
      })
      expect(request).not.toHaveProperty('description')
    }
    expect(headersOf(requests[0])).toEqual({
      'User-Agent': UA,
      Referer: 'https://example.com/list.html',
      Cookie: `deep=d; sid=${SECRET}; wide=w; tls=s`,
    })
    // noReferrer, another host (domain cookie only), plain http (no secure).
    expect(headersOf(requests[1])).toEqual({
      'User-Agent': UA,
      Cookie: 'wide=w',
    })
    expect(requests[2]).toEqual({
      type: 'bt',
      payload: { kind: 'magnet', uri: 'magnet:?xt=urn:btih:abcdef&dn=c' },
      selectedFiles: [],
      saveDir: '/night',
      queueId: 'night',
      start: true,
    })
    // FTP carries no HTTP headers at all.
    expect(headersOf(requests[3])).toEqual({})
    expect(settled()).toEqual([
      { batchId, outcome: 'added', created: 4, failed: 0 },
    ])
    expect(service.getLastQueueId()).toBe('night')
  })

  it('adds held tasks with later and falls back to the global folder', async () => {
    const { service, createTask, offer } = setup()
    await service.resolve({
      batchId: offer(),
      action: 'later',
      items: [{ itemId: '0' }],
      queueId: 'main',
      saveMode: 'queue-default',
    })
    expect(createTask.mock.calls[0]?.[0]).toMatchObject({
      saveDir: '/downloads',
      queueId: 'main',
      start: false,
    })
  })

  it('uses a validated directory and remembers it for the queue', async () => {
    const { service, createTask, updateQueue, offer } = setup()
    const result = await service.resolve({
      batchId: offer(),
      action: 'start',
      items: [{ itemId: '0' }],
      queueId: 'night',
      saveMode: 'directory',
      saveDir: '/picked',
      rememberQueueDir: true,
    })
    expect(result.ok).toBe(true)
    expect(createTask.mock.calls[0]?.[0]).toMatchObject({
      saveDir: '/picked/canonical',
    })
    expect(updateQueue).toHaveBeenCalledWith({
      queueId: 'night',
      patch: { defaultSaveDir: '/picked/canonical' },
    })
  })

  it('keeps the batch pending on an unusable directory or queue', async () => {
    const { service, coordinator, createTask, offer, settled } = setup()
    const batchId = offer()
    await expect(
      service.resolve({
        batchId,
        action: 'start',
        items: ALL,
        queueId: 'main',
        saveMode: 'directory',
        saveDir: '/bad/dir',
      })
    ).resolves.toEqual({ ok: false, error: { code: 'directoryUnavailable' } })
    await expect(
      service.resolve({
        batchId,
        action: 'start',
        items: ALL,
        queueId: 'gone',
        saveMode: 'queue-default',
      })
    ).resolves.toEqual({ ok: false, error: { code: 'queueNotFound' } })
    expect(createTask).not.toHaveBeenCalled()
    expect(settled()).toEqual([])
    expect(coordinator.listPending()).toHaveLength(1)
  })

  it('uses item descriptions, else link text when enabled', async () => {
    const { service, createTask, offer, settings } = setup()
    settings.linkTextAsDescription = true
    await service.resolve({
      batchId: offer(),
      action: 'start',
      items: [
        { itemId: '0' },
        { itemId: '1', description: '  ' },
        { itemId: '2', description: ' Mine ' },
      ],
      queueId: 'main',
      saveMode: 'queue-default',
    })
    const descriptions = createTask.mock.calls.map(
      ([r]) => (r as { description?: string }).description
    )
    expect(descriptions).toEqual(['Alpha', undefined, 'Mine'])
  })

  it('passes a sanitized filename override for http links only', async () => {
    const { service, createTask, offer } = setup()
    await service.resolve({
      batchId: offer(),
      action: 'start',
      items: [
        { itemId: '0', filename: 'dir/name.zip' },
        { itemId: '2', filename: 'ignored.torrent' },
      ],
      queueId: 'main',
      saveMode: 'queue-default',
    })
    expect(createTask.mock.calls[0]?.[0]).toMatchObject({
      filename: 'dir_name.zip',
    })
    expect(createTask.mock.calls[1]?.[0]).not.toHaveProperty('filename')
  })

  it('reports per-item failures without aborting the others', async () => {
    const { service, createTask, offer, settled, log } = setup()
    createTask
      .mockImplementationOnce(async () => {
        throw new Error(`boom ${SECRET}`)
      })
      .mockImplementationOnce(
        async () => ({ outcome: 'invalid-source', failure: {} }) as never
      )
    const batchId = offer()
    const result = await service.resolve({
      batchId,
      action: 'start',
      items: [...ALL, { itemId: '99' }, { itemId: '0' }],
      queueId: 'main',
      saveMode: 'queue-default',
    })
    expect(result).toEqual({
      ok: true,
      created: ['t1', 't2'],
      failed: [
        { itemId: '0', reason: 'failed' },
        { itemId: '1', reason: 'invalidSource' },
        { itemId: '99', reason: 'unknownItem' },
      ],
    })
    expect(createTask).toHaveBeenCalledTimes(4)
    expect(settled()).toEqual([
      { batchId, outcome: 'added', created: 2, failed: 3 },
    ])
    expect(JSON.stringify(log.warn.mock.calls)).not.toContain(SECRET)
  })

  it('settles once: a second resolve or a cancel finds nothing', async () => {
    const { service, offer, settled } = setup()
    const batchId = offer()
    const commit = {
      batchId,
      action: 'start' as const,
      items: [{ itemId: '0' }],
      queueId: 'main',
      saveMode: 'queue-default' as const,
    }
    await service.resolve(commit)
    await expect(service.resolve(commit)).resolves.toEqual({
      ok: false,
      error: { code: 'notFound' },
    })
    await expect(
      service.resolve({ batchId, action: 'cancel' })
    ).resolves.toEqual({ ok: false, error: { code: 'notFound' } })
    expect(settled()).toHaveLength(1)
  })

  it('cancels a pending batch without creating anything', async () => {
    const { service, createTask, offer, settled } = setup()
    const batchId = offer()
    await expect(
      service.resolve({ batchId, action: 'cancel' })
    ).resolves.toEqual({ ok: true, created: [], failed: [] })
    expect(createTask).not.toHaveBeenCalled()
    expect(settled()).toEqual([
      { batchId, outcome: 'cancelled', created: 0, failed: 0 },
    ])
  })
})

describe('LinkBatchService.probe', () => {
  it('probes http items with the stored context, at most four at a time', async () => {
    let active = 0
    let peak = 0
    const probeUrl = vi.fn(async (_request: ProbeDownloadUrlRequest) => {
      active += 1
      peak = Math.max(peak, active)
      await new Promise((resolve) => setTimeout(resolve, 5))
      active -= 1
      return {
        ok: true as const,
        filename: 'server.zip',
        sizeBytes: 42,
        resumable: true,
      }
    })
    const { service, coordinator } = setup({ probeUrl })
    const many = coordinator.offer(
      {
        ...OFFER,
        items: Array.from({ length: 10 }, (_, i) => ({
          url: `https://example.com/files/${i}.zip`,
          kind: 'link' as const,
        })),
      },
      { kind: 'renderer' }
    )
    if (!many.ok) throw new Error('offer refused')
    const result = await service.probe({
      batchId: many.batchId,
      itemIds: Array.from({ length: 10 }, (_, i) => String(i)),
    })
    expect(result).toHaveLength(10)
    expect(result[9]).toEqual({
      itemId: '9',
      sizeBytes: 42,
      filename: 'server.zip',
    })
    expect(peak).toBeLessThanOrEqual(LINK_BATCH_PROBE_CONCURRENCY)
    expect(peak).toBeGreaterThan(1)
    expect(probeUrl.mock.calls[0]?.[0]).toEqual({
      url: 'https://example.com/files/0.zip',
      referer: 'https://example.com/list.html',
      userAgent: UA,
      cookie: `deep=d; sid=${SECRET}; wide=w; tls=s`,
    })
  })

  it('reports nulls for non-http, failed and unknown items', async () => {
    const { service, probeUrl, offer } = setup()
    probeUrl.mockResolvedValueOnce({ ok: false } as never)
    const batchId = offer()
    const result = await service.probe({
      batchId,
      itemIds: ['1', '2', '3', '1', '42'],
    })
    expect(result).toEqual([
      { itemId: '1', sizeBytes: null, filename: null },
      { itemId: '2', sizeBytes: null, filename: null },
      { itemId: '3', sizeBytes: null, filename: null },
    ])
    expect(probeUrl).toHaveBeenCalledOnce()
    expect(probeUrl.mock.calls[0]?.[0]).toEqual({
      url: 'http://cdn.example.com/b.zip',
      userAgent: UA,
      cookie: 'wide=w',
    })
    await expect(
      service.probe({
        batchId: '00000000-0000-4000-8000-ffffffffffff',
        itemIds: ['0'],
      })
    ).resolves.toEqual([])
  })
})

describe('LinkBatchService.addLinks', () => {
  it('creates immediately in the requested queue with scoped cookies', async () => {
    const { service, createTask } = setup()
    const result = await service.addLinks({
      items: [
        {
          url: 'https://example.com/files/a.zip',
          text: 'A',
          referer: 'https://example.com/p',
        },
        { url: 'https://other.org/b.zip' },
      ],
      cookies: JAR,
      userAgent: UA,
      action: 'later',
      queueId: 'night',
    })
    expect(result).toEqual({ created: ['t1', 't2'], failed: 0 })
    const [first, second] = createTask.mock.calls.map(([r]) => r)
    expect(first).toMatchObject({
      saveDir: '/night',
      queueId: 'night',
      start: false,
    })
    expect(headersOf(first)).toEqual({
      'User-Agent': UA,
      Referer: 'https://example.com/p',
      Cookie: `deep=d; sid=${SECRET}; wide=w; tls=s`,
    })
    expect(headersOf(second)).toEqual({
      'User-Agent': UA,
      Cookie: `o=${SECRET}`,
    })
  })

  it('falls back to the last-used queue, then main', async () => {
    const { service, createTask } = setup()
    await service.addLinks({
      items: [{ url: 'https://example.com/a.zip' }],
      action: 'start',
      queueId: 'missing',
    })
    expect(createTask.mock.calls[0]?.[0]).toMatchObject({
      queueId: 'main',
      saveDir: '/downloads',
      start: true,
    })
    await service.addLinks({
      items: [{ url: 'https://example.com/a.zip' }],
      action: 'start',
      queueId: 'night',
    })
    await service.addLinks({
      items: [{ url: 'https://example.com/b.zip' }],
      action: 'start',
    })
    expect(createTask.mock.calls[2]?.[0]).toMatchObject({ queueId: 'night' })
  })

  it('counts failures', async () => {
    const { service, createTask } = setup()
    createTask.mockRejectedValueOnce(new Error('nope'))
    await expect(
      service.addLinks({
        items: [
          { url: 'https://example.com/a.zip' },
          { url: 'https://example.com/b.zip' },
        ],
        action: 'start',
      })
    ).resolves.toEqual({ created: ['t1'], failed: 1 })
  })
})
