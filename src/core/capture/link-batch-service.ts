import { serializeCookieHeader } from '@core/bridge-receiver/bridge-receiver'
import { stripHopByHopHeaders } from '@core/bridge-receiver/header-replay'
import { getLogger } from '@core/logger'
import type { DownloadQueueService } from '@core/queue/queue-service'
import { sanitizeLinkFilename } from '@shared/lib/link-classify'
import type { TaskCreateRequest } from '@shared/schemas/add-task'
import type { LinkPickerSettings } from '@shared/schemas/app-settings'
import type {
  ProbeDownloadUrlRequest,
  ProbeDownloadUrlResult,
} from '@shared/schemas/download-capture'
import {
  MAIN_QUEUE_ID,
  MAX_TASK_DESCRIPTION_LENGTH,
} from '@shared/schemas/download-queue'
import type {
  LinkBatchItemFailureReason,
  ProbeLinkBatchItemsRequest,
  ProbeLinkBatchItemsResult,
  ResolveLinkBatchRequest,
  ResolveLinkBatchResult,
} from '@shared/schemas/link-batch'
import type {
  LinkBatchContext,
  LinkBatchCookie,
  LinkBatchCoordinator,
  LinkBatchHostCookies,
} from './link-batch-coordinator'

/** Concurrent HEAD/GET probes per `probe()` call. */
export const LINK_BATCH_PROBE_CONCURRENCY = 4

const MAGNET = /^magnet:\?/i
const CREATED_OUTCOMES = new Set(['created', 'reused', 'rechecked'])

interface Logger {
  info(details: object, message: string): void
  warn(details: object, message: string): void
}

export interface LinkBatchServiceDeps {
  coordinator: Pick<LinkBatchCoordinator, 'cancel' | 'claim' | 'peek'>
  /**
   * The shell's `Commands.CreateTask` handler, so queue admission, held
   * (`start: false`) creation, plugin activation and directory history work
   * exactly as for the add-task form. Resolves `TaskCreateCommandResult`.
   */
  createTask: (request: TaskCreateRequest) => Promise<unknown>
  queues: Pick<DownloadQueueService, 'getQueue' | 'updateQueue'>
  getDefaultSaveDir: () => string
  /**
   * Validates and canonicalizes a user-chosen directory exactly as the shell
   * does for a queue's default folder; rejects one it does not accept.
   */
  resolveSaveDir: (dir: string) => Promise<string>
  getSettings: () => Pick<LinkPickerSettings, 'linkTextAsDescription'>
  /** `Queries.ProbeDownloadUrl`'s handler (proxy-aware, never throws). */
  probeUrl: (
    request: ProbeDownloadUrlRequest
  ) => Promise<ProbeDownloadUrlResult>
  log?: Logger
}

/** One link of `karox/links/add`. */
export interface DirectAddItem {
  readonly url: string
  readonly text?: string
  readonly referer?: string
}

export interface DirectAddRequest {
  readonly items: readonly DirectAddItem[]
  readonly cookies?: readonly LinkBatchHostCookies[]
  readonly userAgent?: string
  readonly action: 'start' | 'later'
  readonly queueId?: string
}

function hasControlCharacter(value: string, allowTab: boolean): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code === 0x09 && allowTab) continue
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function isSafeCookie(cookie: LinkBatchCookie): boolean {
  return (
    cookie.name.length > 0 &&
    !/[\s;=,]/.test(cookie.name) &&
    !hasControlCharacter(cookie.name, false) &&
    !cookie.value.includes(';') &&
    !hasControlCharacter(cookie.value, false)
  )
}

function domainMatches(host: string, cookieDomain: string): boolean {
  const domain = cookieDomain.toLowerCase()
  if (domain.startsWith('.')) {
    const bare = domain.slice(1)
    return bare.length > 0 && (host === bare || host.endsWith(domain))
  }
  return host === domain
}

function pathMatches(requestPath: string, cookiePath: string): boolean {
  const path = cookiePath || '/'
  if (requestPath === path) return true
  if (!requestPath.startsWith(path)) return false
  return path.endsWith('/') || requestPath.charAt(path.length) === '/'
}

/**
 * The forwarded cookies a request to `url` would carry (RFC 6265 §5.4):
 * domain and path match, `secure` only over https, longest path first.
 * Cookies whose name or value could break a header are dropped.
 */
export function selectCookiesForUrl(
  jar: readonly LinkBatchHostCookies[],
  url: string
): LinkBatchCookie[] {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return []
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return []
  const host = parsed.hostname.toLowerCase()
  const selected: LinkBatchCookie[] = []
  const seen = new Set<string>()
  for (const group of jar) {
    for (const cookie of group.cookies) {
      const domain = cookie.domain || group.host
      if (!domainMatches(host, domain)) continue
      if (!pathMatches(parsed.pathname, cookie.path)) continue
      if (cookie.secure && parsed.protocol !== 'https:') continue
      if (!isSafeCookie(cookie)) continue
      const key = `${cookie.name}\u0000${domain}\u0000${cookie.path}`
      if (seen.has(key)) continue
      seen.add(key)
      selected.push(cookie)
    }
  }
  return selected.sort(
    (a, b) => (b.path || '/').length - (a.path || '/').length
  )
}

function isHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url)
}

/** Request headers for one link: User-Agent, Referer and its own Cookie.
 *  Only http(s) links carry any. */
function requestHeaders(
  url: string,
  context: {
    referer?: string
    userAgent?: string
    cookies: readonly LinkBatchHostCookies[]
  }
): { name: string; value: string }[] {
  if (!isHttpUrl(url)) return []
  const base: Record<string, string> = {}
  if (context.userAgent && !hasControlCharacter(context.userAgent, true)) {
    base['User-Agent'] = context.userAgent
  }
  if (context.referer && !hasControlCharacter(context.referer, false)) {
    base.Referer = context.referer
  }
  const headers = Object.entries(stripHopByHopHeaders(base)).map(
    ([name, value]) => ({ name, value })
  )
  const cookie = serializeCookieHeader(
    selectCookiesForUrl(context.cookies, url)
  )
  if (cookie) headers.push({ name: 'Cookie', value: cookie })
  return headers
}

function clampDescription(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  if (!trimmed) return undefined
  return trimmed.slice(0, MAX_TASK_DESCRIPTION_LENGTH)
}

type CreateOutcome =
  | { ok: true; taskId: string }
  | { ok: false; reason: LinkBatchItemFailureReason }

function interpretCreateResult(result: unknown): CreateOutcome {
  if (typeof result === 'object' && result !== null) {
    const { outcome, taskId } = result as {
      outcome?: unknown
      taskId?: unknown
    }
    if (
      typeof outcome === 'string' &&
      CREATED_OUTCOMES.has(outcome) &&
      typeof taskId === 'string' &&
      taskId.length > 0
    ) {
      return { ok: true, taskId }
    }
    if (outcome === 'invalid-source')
      return { ok: false, reason: 'invalidSource' }
    if (outcome === 'conflict') return { ok: false, reason: 'conflict' }
  }
  return { ok: false, reason: 'failed' }
}

/**
 * Turns the user's picks into tasks. Every task goes through the shell's
 * own create-task command; one failing link never aborts the others.
 * Cookies and forwarded headers are read from the coordinator's private
 * context and never returned or logged.
 */
export class LinkBatchService {
  private lastQueueId: string | null = null
  private readonly log: Logger

  constructor(private readonly deps: LinkBatchServiceDeps) {
    this.log = deps.log ?? getLogger('link-batch')
  }

  /** The queue of the last successful commit or direct add. */
  getLastQueueId(): string | null {
    return this.lastQueueId
  }

  async resolve(
    request: ResolveLinkBatchRequest
  ): Promise<ResolveLinkBatchResult> {
    if (request.action === 'cancel') {
      return this.deps.coordinator.cancel(request.batchId)
        ? { ok: true, created: [], failed: [] }
        : { ok: false, error: { code: 'notFound' } }
    }
    if (!this.deps.coordinator.peek(request.batchId)) {
      return { ok: false, error: { code: 'notFound' } }
    }
    const queue = this.deps.queues.getQueue(request.queueId)
    if (!queue) return { ok: false, error: { code: 'queueNotFound' } }

    let saveDir: string
    if (request.saveMode === 'directory') {
      try {
        saveDir = await this.deps.resolveSaveDir(request.saveDir ?? '')
      } catch {
        return { ok: false, error: { code: 'directoryUnavailable' } }
      }
    } else {
      saveDir = queue.config.defaultSaveDir || this.deps.getDefaultSaveDir()
    }

    // Validation awaited: the batch may have expired or been cancelled.
    const claimed = this.deps.coordinator.claim(request.batchId)
    if (!claimed) return { ok: false, error: { code: 'notFound' } }

    const created: string[] = []
    const failed: { itemId: string; reason: LinkBatchItemFailureReason }[] = []
    try {
      const { linkTextAsDescription } = this.deps.getSettings()
      const seen = new Set<string>()
      for (const pick of request.items) {
        if (seen.has(pick.itemId)) continue
        seen.add(pick.itemId)
        const item = claimed.item(pick.itemId)
        if (!item) {
          failed.push({ itemId: pick.itemId, reason: 'unknownItem' })
          continue
        }
        const filename =
          pick.filename === undefined
            ? undefined
            : sanitizeLinkFilename(pick.filename) || undefined
        const outcome = await this.createOne({
          url: item.url,
          saveDir,
          queueId: queue.id,
          start: request.action === 'start',
          filename,
          description:
            clampDescription(pick.description) ??
            (linkTextAsDescription ? clampDescription(item.text) : undefined),
          context: claimed.context,
          noReferrer: item.noReferrer,
        })
        if (outcome.ok) created.push(outcome.taskId)
        else failed.push({ itemId: pick.itemId, reason: outcome.reason })
      }
    } finally {
      claimed.settle('added', {
        created: created.length,
        failed: failed.length,
      })
    }

    if (created.length > 0) {
      this.lastQueueId = queue.id
      if (request.saveMode === 'directory' && request.rememberQueueDir) {
        await this.rememberQueueDir(queue.id, saveDir)
      }
    }
    return { ok: true, created, failed }
  }

  /** `karox/links/add`: create without a picker. */
  async addLinks(
    request: DirectAddRequest
  ): Promise<{ created: string[]; failed: number }> {
    const queue = this.pickQueue(request.queueId)
    const saveDir =
      queue?.config.defaultSaveDir || this.deps.getDefaultSaveDir()
    const queueId = queue?.id ?? MAIN_QUEUE_ID
    const { linkTextAsDescription } = this.deps.getSettings()
    const created: string[] = []
    let failed = 0
    for (const item of request.items) {
      const outcome = await this.createOne({
        url: item.url,
        saveDir,
        queueId,
        start: request.action === 'start',
        description: linkTextAsDescription
          ? clampDescription(item.text)
          : undefined,
        context: {
          ...(item.referer === undefined ? {} : { referer: item.referer }),
          ...(request.userAgent === undefined
            ? {}
            : { userAgent: request.userAgent }),
          cookies: request.cookies ?? [],
        },
        noReferrer: false,
      })
      if (outcome.ok) created.push(outcome.taskId)
      else failed += 1
    }
    if (created.length > 0) this.lastQueueId = queueId
    this.log.info(
      { items: request.items.length, created: created.length, failed },
      'links added without picker'
    )
    return { created, failed }
  }

  /**
   * Size and server file name of pending items, probed with the batch's own
   * referer, User-Agent and per-link cookies. Non-http(s) links and failed
   * probes report `null`s; an unknown or settled batch yields `[]`.
   */
  async probe(
    request: ProbeLinkBatchItemsRequest
  ): Promise<ProbeLinkBatchItemsResult> {
    const batch = this.deps.coordinator.peek(request.batchId)
    if (!batch) return []
    const items = [...new Set(request.itemIds)].flatMap((itemId) => {
      const item = batch.item(itemId)
      return item ? [item] : []
    })
    const results: ProbeLinkBatchItemsResult = items.map((item) => ({
      itemId: item.itemId,
      sizeBytes: null,
      filename: null,
    }))
    let next = 0
    const worker = async () => {
      while (next < items.length) {
        const index = next
        next += 1
        const item = items[index]
        if (!item || !isHttpUrl(item.url)) continue
        const probed = await this.probeOne(
          item.url,
          item.noReferrer,
          batch.context
        )
        if (probed.ok) {
          results[index] = {
            itemId: item.itemId,
            sizeBytes: probed.sizeBytes,
            filename: probed.filename,
          }
        }
      }
    }
    await Promise.all(
      Array.from(
        { length: Math.min(LINK_BATCH_PROBE_CONCURRENCY, items.length) },
        worker
      )
    )
    return results
  }

  private async probeOne(
    url: string,
    noReferrer: boolean,
    context: LinkBatchContext
  ): Promise<ProbeDownloadUrlResult> {
    const headers = requestHeaders(url, {
      ...(noReferrer || context.referer === undefined
        ? {}
        : { referer: context.referer }),
      ...(context.userAgent === undefined
        ? {}
        : { userAgent: context.userAgent }),
      cookies: context.cookies,
    })
    const header = (name: string) => headers.find((h) => h.name === name)?.value
    const referer = header('Referer')
    const userAgent = header('User-Agent')
    const cookie = header('Cookie')
    try {
      return await this.deps.probeUrl({
        url,
        ...(referer ? { referer } : {}),
        ...(userAgent ? { userAgent } : {}),
        ...(cookie ? { cookie } : {}),
      })
    } catch {
      return { ok: false }
    }
  }

  private pickQueue(requested: string | undefined) {
    for (const id of [requested, this.lastQueueId, MAIN_QUEUE_ID]) {
      if (!id) continue
      const queue = this.deps.queues.getQueue(id)
      if (queue) return queue
    }
    return null
  }

  private async createOne(args: {
    url: string
    saveDir: string
    queueId: string
    start: boolean
    filename?: string
    description?: string
    context: LinkBatchContext
    noReferrer: boolean
  }): Promise<CreateOutcome> {
    const placement = {
      saveDir: args.saveDir,
      queueId: args.queueId,
      start: args.start,
      ...(args.description === undefined
        ? {}
        : { description: args.description }),
    }
    const request: TaskCreateRequest = MAGNET.test(args.url)
      ? {
          type: 'bt',
          payload: { kind: 'magnet', uri: args.url },
          selectedFiles: [],
          ...placement,
        }
      : {
          type: 'http',
          uris: [args.url],
          ...(args.filename === undefined ? {} : { filename: args.filename }),
          headers: requestHeaders(args.url, {
            ...(args.noReferrer || args.context.referer === undefined
              ? {}
              : { referer: args.context.referer }),
            ...(args.context.userAgent === undefined
              ? {}
              : { userAgent: args.context.userAgent }),
            cookies: args.context.cookies,
          }),
          ...placement,
        }
    try {
      return interpretCreateResult(await this.deps.createTask(request))
    } catch (err) {
      // The error of a create carrying cookies is logged by kind only.
      this.log.warn(
        { errName: err instanceof Error ? err.name : typeof err },
        'link batch task creation failed'
      )
      return { ok: false, reason: 'failed' }
    }
  }

  private async rememberQueueDir(queueId: string, dir: string): Promise<void> {
    try {
      const result = await this.deps.queues.updateQueue({
        queueId,
        patch: { defaultSaveDir: dir },
      })
      if (!result.ok) {
        this.log.warn(
          { queueId, code: result.code },
          'remember queue dir refused'
        )
      }
    } catch (err) {
      this.log.warn({ err, queueId }, 'remember queue dir failed')
    }
  }
}
