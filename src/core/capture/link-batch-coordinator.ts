import { randomUUID } from 'node:crypto'
import { getLogger } from '@core/logger'
import {
  classifyLink,
  findDuplicateLinks,
  MAX_LINK_FILENAME_LENGTH,
} from '@shared/lib/link-classify'
import { type EventChannel, Events } from '@shared/protocol/events'
import {
  type LinkBatchItemKind,
  type LinkBatchOrigin,
  type LinkBatchPresentation,
  type LinkBatchRequest,
  type LinkBatchSettled,
  linkBatchRequestSchema,
} from '@shared/schemas/link-batch'

/** How long a batch waits for the user. Expiry CANCELS: nothing is added. */
export const LINK_BATCH_TIMEOUT_MS = 15 * 60_000
/** Batches that may wait at once, from every source together. */
export const LINK_BATCH_MAX_PENDING = 4
/** Accepted offers per extension session within the window. */
export const LINK_BATCH_RATE_LIMIT = Object.freeze({
  maxOffers: 6,
  windowMs: 60_000,
})

/** A cookie as the extension forwards it (`@motrix/mdxp` `Cookie`). */
export interface LinkBatchCookie {
  readonly name: string
  readonly value: string
  readonly domain: string
  readonly path: string
  readonly secure: boolean
}

export interface LinkBatchHostCookies {
  readonly host: string
  readonly cookies: readonly LinkBatchCookie[]
}

export interface LinkBatchOfferItem {
  readonly url: string
  readonly text?: string
  readonly kind: LinkBatchItemKind
  readonly onPageImage?: boolean
  /** The page asked for no `Referer` for this link. */
  readonly noReferrer?: boolean
}

/** A batch as a requester offers it, including its private context. */
export interface LinkBatchOffer {
  readonly origin: LinkBatchOrigin
  readonly page?: { readonly url: string; readonly title?: string }
  readonly items: readonly LinkBatchOfferItem[]
  readonly userAgent?: string
  readonly cookies?: readonly LinkBatchHostCookies[]
}

export type LinkBatchOfferSource =
  | { readonly kind: 'renderer' }
  | {
      readonly kind: 'extension'
      /** Rate-limit key: the extension session (`browser:extensionId`). */
      readonly sessionKey: string
      /** Called once when the batch settles (e.g. `karox/links/settled`). */
      readonly onSettled?: (settled: LinkBatchSettled) => void
    }

export type LinkBatchOfferResult =
  | {
      readonly ok: true
      readonly batchId: string
      readonly presented: LinkBatchPresentation
    }
  | {
      readonly ok: false
      readonly reason: 'busy' | 'rate-limited'
      /** When a retry may succeed (rate limit only). */
      readonly retryAfterMs?: number
    }

/** Private per-item data the renderer never sees. */
export interface LinkBatchPrivateItem {
  readonly itemId: string
  readonly url: string
  readonly text?: string
  readonly noReferrer: boolean
}

/** Private per-batch request context. Never published, never logged. */
export interface LinkBatchContext {
  /** The offering page, usable as `Referer` (http/https only). */
  readonly referer?: string
  readonly userAgent?: string
  readonly cookies: readonly LinkBatchHostCookies[]
}

export interface PendingLinkBatchView {
  readonly request: LinkBatchRequest
  readonly context: LinkBatchContext
  item(itemId: string): LinkBatchPrivateItem | undefined
}

/**
 * A batch taken out of the pending set for committing. It no longer expires
 * or cancels; its owner must call `settle` exactly once.
 */
export interface ClaimedLinkBatch extends PendingLinkBatchView {
  settle(outcome: 'added', counts: { created: number; failed: number }): void
}

/** Shows a new batch somewhere and says where. */
export interface LinkBatchPresenter {
  present(batch: LinkBatchRequest): LinkBatchPresentation
}

/** What a desktop picker window implements to receive new batches. */
export interface LinkPickerWindowPresenter {
  /** Queue the batch for display (it is already pending and published). */
  show(batch: LinkBatchRequest): void
}

export interface LinkBatchPresenterSlot extends LinkBatchPresenter {
  /** Install the picker window presenter; returns its removal. */
  register(presenter: LinkPickerWindowPresenter): () => void
}

/**
 * Desktop presentation: `'window'` once a picker window presenter is
 * registered, otherwise `'no-client'` (the batch stays pending, listed by
 * `Queries.ListPendingLinkBatches`, until it expires).
 */
export function createLinkBatchPresenterSlot(): LinkBatchPresenterSlot {
  let current: LinkPickerWindowPresenter | null = null
  return {
    register(presenter) {
      current = presenter
      return () => {
        if (current === presenter) current = null
      }
    },
    present(batch) {
      if (!current) return 'no-client'
      current.show(batch)
      return 'window'
    },
  }
}

/**
 * Web presentation: connected web UI tabs show the dialog themselves from
 * `Events.LinkBatchRequested`, so the batch is `'web-dialog'` when at least
 * one renderer event client is connected and `'no-client'` otherwise.
 */
export function createEventClientPresenter(
  countEventClients: () => number
): LinkBatchPresenter {
  return {
    present: () => (countEventClients() > 0 ? 'web-dialog' : 'no-client'),
  }
}

interface Logger {
  info(details: object, message: string): void
  warn(details: object, message: string): void
}

export interface LinkBatchCoordinatorDeps {
  /** Publishes `LinkBatchRequested` / `LinkBatchSettled` (core EventBus). */
  emit: (channel: EventChannel, payload: unknown) => void
  presenter: LinkBatchPresenter
  timeoutMs?: number
  maxPending?: number
  rateLimit?: { maxOffers: number; windowMs: number }
  now?: () => number
  mintId?: () => string
  log?: Logger
}

interface PendingEntry {
  readonly request: LinkBatchRequest
  readonly context: LinkBatchContext
  readonly items: ReadonlyMap<string, LinkBatchPrivateItem>
  readonly source: LinkBatchOfferSource
  timer: ReturnType<typeof setTimeout> | null
}

function refererFrom(pageUrl: string | undefined): string | undefined {
  if (!pageUrl) return undefined
  try {
    const parsed = new URL(pageUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined
    }
    // The fragment is never sent as part of a Referer.
    parsed.hash = ''
    return parsed.href
  } catch {
    return undefined
  }
}

/**
 * Holds offered link batches until the user picks from them. Host-neutral:
 * shells present `Events.LinkBatchRequested` (or the pending list) and
 * answer through `LinkBatchService`.
 *
 * Cookies, the forwarded User-Agent and the page referer stay in the
 * private context; the published request and every log line carry only the
 * batch id, origin, page, and the links themselves.
 *
 * Every batch settles exactly once with one `LinkBatchSettled`: `cancelled`
 * (`cancel`, `cancelAll`), `expired` (the timeout — never adds anything), or
 * `added` (a claimed batch, after its tasks were created).
 */
export class LinkBatchCoordinator {
  private readonly pending = new Map<string, PendingEntry>()
  private readonly offersBySession = new Map<string, number[]>()
  private readonly timeoutMs: number
  private readonly maxPending: number
  private readonly rateLimit: { maxOffers: number; windowMs: number }
  private readonly now: () => number
  private readonly mintId: () => string
  private readonly log: Logger

  constructor(private readonly deps: LinkBatchCoordinatorDeps) {
    this.timeoutMs = deps.timeoutMs ?? LINK_BATCH_TIMEOUT_MS
    this.maxPending = deps.maxPending ?? LINK_BATCH_MAX_PENDING
    this.rateLimit = deps.rateLimit ?? LINK_BATCH_RATE_LIMIT
    this.now = deps.now ?? Date.now
    this.mintId = deps.mintId ?? randomUUID
    this.log = deps.log ?? getLogger('link-batch')
  }

  /**
   * Queue a batch and present it. Refuses with `rate-limited` (extension
   * session over its rate) or `busy` (too many pending batches); throws when
   * the links violate the shared request schema.
   */
  offer(
    input: LinkBatchOffer,
    source: LinkBatchOfferSource
  ): LinkBatchOfferResult {
    const now = this.now()
    if (source.kind === 'extension') {
      const retryAfterMs = this.rateLimitedFor(source.sessionKey, now)
      if (retryAfterMs !== null) {
        this.log.info(
          { origin: input.origin, items: input.items.length },
          'link batch offer rate-limited'
        )
        return { ok: false, reason: 'rate-limited', retryAfterMs }
      }
    }
    if (this.pending.size >= this.maxPending) {
      this.log.info(
        { origin: input.origin, items: input.items.length },
        'link batch offer refused: busy'
      )
      return { ok: false, reason: 'busy' }
    }

    const batchId = this.mintId()
    const urls = input.items.map((item) => item.url)
    const duplicates = findDuplicateLinks(urls)
    const privateItems = new Map<string, LinkBatchPrivateItem>()
    const request = linkBatchRequestSchema.parse({
      batchId,
      origin: input.origin,
      ...(input.page
        ? {
            page: {
              url: input.page.url,
              ...(input.page.title === undefined
                ? {}
                : { title: input.page.title }),
            },
          }
        : {}),
      createdAt: now,
      expiresAt: now + this.timeoutMs,
      items: input.items.map((item, index) => {
        const itemId = String(index)
        const duplicateOf = duplicates[index]
        const classified = classifyLink(item.url)
        privateItems.set(itemId, {
          itemId,
          url: item.url,
          ...(item.text === undefined ? {} : { text: item.text }),
          noReferrer: item.noReferrer === true,
        })
        return {
          itemId,
          url: item.url,
          ...(item.text === undefined ? {} : { text: item.text }),
          kind: item.kind,
          ...(item.onPageImage === undefined
            ? {}
            : { onPageImage: item.onPageImage }),
          filename: classified.filename.slice(0, MAX_LINK_FILENAME_LENGTH),
          extension: classified.extension,
          category: classified.category,
          isWebPage: classified.isWebPage,
          ...(duplicateOf === null || duplicateOf === undefined
            ? {}
            : { duplicateOf: String(duplicateOf) }),
        }
      }),
    })

    const userAgent = input.userAgent
    const referer = refererFrom(input.page?.url)
    const entry: PendingEntry = {
      request,
      context: {
        ...(referer === undefined ? {} : { referer }),
        ...(userAgent === undefined ? {} : { userAgent }),
        cookies: input.cookies ?? [],
      },
      items: privateItems,
      source,
      timer: null,
    }
    const timer = setTimeout(
      () => this.settlePending(batchId, 'expired'),
      this.timeoutMs
    )
    // A pending batch must not keep a Node host alive on its own.
    if (typeof timer === 'object' && timer && 'unref' in timer) timer.unref()
    entry.timer = timer
    this.pending.set(batchId, entry)
    if (source.kind === 'extension') this.noteOffer(source.sessionKey, now)
    this.log.info(
      {
        batchId,
        origin: request.origin,
        items: request.items.length,
        source: source.kind,
      },
      'link batch offered'
    )
    this.deps.emit(Events.LinkBatchRequested, request)

    let presented: LinkBatchPresentation = 'no-client'
    try {
      presented = this.deps.presenter.present(request)
    } catch (err) {
      this.log.warn({ err, batchId }, 'link batch presentation failed')
    }
    return { ok: true, batchId, presented }
  }

  /** Pending batches in arrival order (renderer view only). */
  listPending(): LinkBatchRequest[] {
    return [...this.pending.values()].map((entry) => entry.request)
  }

  /** Read access to a pending batch, including its private context. Core
   *  use only (probing); never hand the result to a renderer. */
  peek(batchId: string): PendingLinkBatchView | null {
    const entry = this.pending.get(batchId)
    return entry ? this.view(entry) : null
  }

  /** Settle a pending batch as `cancelled`. False when unknown/settled. */
  cancel(batchId: string): boolean {
    return this.settlePending(batchId, 'cancelled')
  }

  /**
   * Take a pending batch out for committing: it stops expiring and can no
   * longer be cancelled or claimed again. Null when unknown/settled.
   */
  claim(batchId: string): ClaimedLinkBatch | null {
    const entry = this.pending.get(batchId)
    if (!entry) return null
    this.detach(batchId, entry)
    let settled = false
    return {
      ...this.view(entry),
      settle: (outcome, counts) => {
        if (settled) return
        settled = true
        this.publishSettled(entry, {
          batchId,
          outcome,
          created: counts.created,
          failed: counts.failed,
        })
      },
    }
  }

  /**
   * Cancel pending batches: every one (host shutdown), or only those an
   * extension offered (bridge stop/restart, whose sessions go away).
   */
  cancelAll(filter: { source?: LinkBatchOfferSource['kind'] } = {}): void {
    for (const [batchId, entry] of [...this.pending]) {
      if (filter.source && entry.source.kind !== filter.source) continue
      this.settlePending(batchId, 'cancelled')
    }
  }

  private view(entry: PendingEntry): PendingLinkBatchView {
    return {
      request: entry.request,
      context: entry.context,
      item: (itemId) => entry.items.get(itemId),
    }
  }

  private detach(batchId: string, entry: PendingEntry): void {
    this.pending.delete(batchId)
    if (entry.timer) clearTimeout(entry.timer)
    entry.timer = null
  }

  private settlePending(
    batchId: string,
    outcome: 'cancelled' | 'expired'
  ): boolean {
    const entry = this.pending.get(batchId)
    if (!entry) return false
    this.detach(batchId, entry)
    this.publishSettled(entry, { batchId, outcome, created: 0, failed: 0 })
    return true
  }

  private publishSettled(entry: PendingEntry, settled: LinkBatchSettled): void {
    this.log.info(
      {
        batchId: settled.batchId,
        outcome: settled.outcome,
        created: settled.created,
        failed: settled.failed,
      },
      'link batch settled'
    )
    this.deps.emit(Events.LinkBatchSettled, settled)
    if (entry.source.kind === 'extension' && entry.source.onSettled) {
      try {
        entry.source.onSettled(settled)
      } catch (err) {
        this.log.warn(
          { err, batchId: settled.batchId },
          'link batch settled notification failed'
        )
      }
    }
  }

  private rateLimitedFor(sessionKey: string, now: number): number | null {
    const windowStart = now - this.rateLimit.windowMs
    const recent = (this.offersBySession.get(sessionKey) ?? []).filter(
      (at) => at > windowStart
    )
    if (recent.length === 0) this.offersBySession.delete(sessionKey)
    else this.offersBySession.set(sessionKey, recent)
    if (recent.length < this.rateLimit.maxOffers) return null
    const oldest = recent[0] ?? now
    return Math.max(1, oldest + this.rateLimit.windowMs - now)
  }

  private noteOffer(sessionKey: string, now: number): void {
    const recent = this.offersBySession.get(sessionKey) ?? []
    recent.push(now)
    this.offersBySession.set(sessionKey, recent)
  }
}
