import type {
  KaroxLinkHandlers,
  KaroxLinkOfferHandler,
  KaroxLinksAddHandler,
} from '@core/bridge/karox-handlers'
import { isKaroxLinkUrl, makeKaroxBusyError } from '@karox/bridge-protocol'
import { Commands } from '@shared/protocol/commands'
import type {
  CommandHandlerMap,
  QueryHandlerMap,
} from '@shared/protocol/handler-types'
import { Queries } from '@shared/protocol/queries'
import {
  type LinkBatchRequest,
  type OfferLinkBatchResult,
  offerLinkBatchRequestSchema,
  type ProbeLinkBatchItemsResult,
  probeLinkBatchItemsRequestSchema,
  type ResolveLinkBatchResult,
  resolveLinkBatchRequestSchema,
} from '@shared/schemas/link-batch'
import type { LinkBatchCoordinator } from './link-batch-coordinator'
import type { LinkBatchService } from './link-batch-service'

export interface LinkBatchHandlerDeps {
  coordinator: Pick<LinkBatchCoordinator, 'offer' | 'listPending'>
  service: Pick<LinkBatchService, 'resolve' | 'probe' | 'addLinks'>
}

/**
 * Renderer-facing handlers for both shells: `Commands.ResolveLinkBatch`,
 * `Commands.OfferLinkBatch`, `Queries.ListPendingLinkBatches` and
 * `Queries.ProbeLinkBatchItems`. `deps` is read only when a handler runs.
 */
export function createLinkBatchHandlers(deps: LinkBatchHandlerDeps): {
  commands: CommandHandlerMap
  queries: QueryHandlerMap
} {
  return {
    commands: {
      [Commands.ResolveLinkBatch]: async (
        raw: unknown
      ): Promise<ResolveLinkBatchResult> => {
        const parsed = resolveLinkBatchRequestSchema.safeParse(raw)
        if (!parsed.success) return { ok: false, error: { code: 'invalid' } }
        return deps.service.resolve(parsed.data)
      },
      [Commands.OfferLinkBatch]: async (
        raw: unknown
      ): Promise<OfferLinkBatchResult> => {
        const parsed = offerLinkBatchRequestSchema.safeParse(raw)
        if (!parsed.success) return { ok: false, error: { code: 'invalid' } }
        // Only downloadable links: http(s)/ftp with a host, or a magnet.
        const items = parsed.data.items.filter((item) =>
          isKaroxLinkUrl(item.url)
        )
        if (items.length === 0) return { ok: false, error: { code: 'invalid' } }
        const result = deps.coordinator.offer(
          {
            origin: parsed.data.origin,
            ...(parsed.data.page ? { page: parsed.data.page } : {}),
            items,
          },
          { kind: 'renderer' }
        )
        if (!result.ok) return { ok: false, error: { code: 'busy' } }
        return {
          ok: true,
          batchId: result.batchId,
          presented: result.presented,
        }
      },
    },
    queries: {
      [Queries.ListPendingLinkBatches]: async (): Promise<LinkBatchRequest[]> =>
        deps.coordinator.listPending(),
      [Queries.ProbeLinkBatchItems]: async (
        raw: unknown
      ): Promise<ProbeLinkBatchItemsResult> => {
        const parsed = probeLinkBatchItemsRequestSchema.safeParse(raw)
        if (!parsed.success) return []
        return deps.service.probe(parsed.data)
      },
    },
  }
}

/**
 * The `karox/links/offer` and `karox/links/add` handlers a shell plugs into
 * its bridge bootstrap (`KaroxShellOptions.linkHandlers`). The dispatcher
 * has already validated the params against `@karox/bridge-protocol`.
 */
export function createKaroxLinkHandlers(
  deps: LinkBatchHandlerDeps
): Required<KaroxLinkHandlers> {
  const linkOffer: KaroxLinkOfferHandler = async (params, ctx) => {
    const result = deps.coordinator.offer(
      {
        origin: params.origin,
        ...(params.page ? { page: params.page } : {}),
        items: params.items,
        ...(params.userAgent === undefined
          ? {}
          : { userAgent: params.userAgent }),
        ...(params.cookies ? { cookies: params.cookies } : {}),
      },
      {
        kind: 'extension',
        sessionKey: ctx.sessionKey,
        onSettled: (settled) =>
          ctx.notifySettled({ offerId: params.offerId, ...settled }),
      }
    )
    if (!result.ok) {
      throw result.reason === 'rate-limited'
        ? makeKaroxBusyError(
            'too many link offers',
            Math.ceil((result.retryAfterMs ?? 1000) / 1000)
          )
        : makeKaroxBusyError('too many pending link batches')
    }
    return { batchId: result.batchId, presented: result.presented }
  }

  const linksAdd: KaroxLinksAddHandler = async (params) =>
    deps.service.addLinks({
      items: params.items,
      action: params.action,
      ...(params.queueId === undefined ? {} : { queueId: params.queueId }),
      ...(params.userAgent === undefined
        ? {}
        : { userAgent: params.userAgent }),
      ...(params.cookies ? { cookies: params.cookies } : {}),
    })

  return { linkOffer, linksAdd }
}
