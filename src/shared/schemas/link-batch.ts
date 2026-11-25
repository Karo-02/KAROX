import {
  LINK_CATEGORIES,
  MAX_LINK_FILENAME_LENGTH,
} from '@shared/lib/link-classify'
import { z } from 'zod'
import { DIRECTORY_PREFERENCES_PATH_LIMIT } from './directory-preferences'
import { MAX_TASK_DESCRIPTION_LENGTH, queueIdSchema } from './download-queue'
import { MAX_DOWNLOAD_URL_BYTES } from './download-source'

/** Links in one batch (matches the extension protocol's offer limit). */
export const MAX_LINK_BATCH_ITEMS = 2000
/** Item ids one `Queries.ProbeLinkBatchItems` call may name. */
export const MAX_LINK_BATCH_PROBE_ITEMS = 200
const MAX_LINK_TEXT_LENGTH = 1024
const MAX_ITEM_ID_LENGTH = 16

const linkUrlSchema = z.string().min(1).max(MAX_DOWNLOAD_URL_BYTES)
const linkTextSchema = z.string().max(MAX_LINK_TEXT_LENGTH)
const itemIdSchema = z.string().min(1).max(MAX_ITEM_ID_LENGTH)
const directorySchema = z.string().min(1).max(DIRECTORY_PREFERENCES_PATH_LIMIT)

/**
 * Where a batch came from: an extension context menu on a selection or the
 * whole page, a copy (extension copy detection or the app's own clipboard
 * monitor / web paste), or the extension's quick-add box.
 */
export const linkBatchOriginSchema = z.enum([
  'selection',
  'page',
  'clipboard',
  'quick-add',
])
export const linkBatchItemKindSchema = z.enum([
  'link',
  'image',
  'media',
  'text',
])
export const linkCategorySchema = z.enum(LINK_CATEGORIES)

/** How the picker chooses the folder: each item's queue default (falling
 *  back to the global default), or one explicit directory. */
export const linkBatchSaveModeSchema = z.enum(['queue-default', 'directory'])

const linkBatchPageSchema = z.object({
  url: linkUrlSchema,
  title: linkTextSchema.optional(),
})

/**
 * One offered link as the renderer sees it. `filename`, `extension`,
 * `category` and `isWebPage` are derived from the URL by
 * `@shared/lib/link-classify`; `duplicateOf` names the earlier item with
 * the same URL (fragment ignored).
 */
export const linkBatchItemSchema = z.object({
  itemId: itemIdSchema,
  url: linkUrlSchema,
  text: linkTextSchema.optional(),
  kind: linkBatchItemKindSchema,
  onPageImage: z.boolean().optional(),
  filename: z.string().max(MAX_LINK_FILENAME_LENGTH),
  extension: z.string().max(10),
  category: linkCategorySchema,
  isWebPage: z.boolean(),
  duplicateOf: itemIdSchema.optional(),
})

/**
 * A batch of links waiting for the user's picks. Payload of
 * `Events.LinkBatchRequested` and an item of `Queries.ListPendingLinkBatches`.
 * It never carries cookies, the forwarded User-Agent or any other request
 * header: those stay in the core coordinator.
 */
export const linkBatchRequestSchema = z.object({
  batchId: z.uuid(),
  origin: linkBatchOriginSchema,
  page: linkBatchPageSchema.optional(),
  /** Epoch milliseconds. */
  createdAt: z.number().int().nonnegative(),
  /** Epoch milliseconds after which the batch settles `expired`. */
  expiresAt: z.number().int().nonnegative(),
  items: z.array(linkBatchItemSchema).min(1).max(MAX_LINK_BATCH_ITEMS),
})
export const pendingLinkBatchesSchema = z.array(linkBatchRequestSchema)

const resolveItemSchema = z
  .object({
    itemId: itemIdSchema,
    /** Overrides the derived name; ignored for magnet links. */
    filename: z.string().trim().min(1).max(MAX_LINK_FILENAME_LENGTH).optional(),
    description: z.string().max(MAX_TASK_DESCRIPTION_LENGTH).optional(),
  })
  .strict()

/**
 * `Commands.ResolveLinkBatch`. `cancel` needs only the batch id. `start`
 * creates the selected items and starts them; `later` adds them held in the
 * queue. `saveMode: 'directory'` requires `saveDir`; `rememberQueueDir` then
 * stores it as the queue's default folder once a task was created.
 */
export const resolveLinkBatchRequestSchema = z.discriminatedUnion('action', [
  z.object({ batchId: z.uuid(), action: z.literal('cancel') }),
  z
    .object({
      batchId: z.uuid(),
      action: z.enum(['start', 'later']),
      items: z.array(resolveItemSchema).min(1).max(MAX_LINK_BATCH_ITEMS),
      queueId: queueIdSchema,
      saveMode: linkBatchSaveModeSchema,
      saveDir: directorySchema.optional(),
      rememberQueueDir: z.boolean().optional(),
    })
    .strict()
    .refine((v) => v.saveMode !== 'directory' || v.saveDir !== undefined, {
      message: 'saveDir is required for saveMode directory',
      path: ['saveDir'],
    }),
])

export const linkBatchItemFailureReasonSchema = z.enum([
  /** The item id is not part of the batch. */
  'unknownItem',
  /** The link was refused as a download source. */
  'invalidSource',
  /** A torrent with the same content conflicts with an existing task. */
  'conflict',
  /** Task creation failed for another reason. */
  'failed',
])

export const resolveLinkBatchErrorCodeSchema = z.enum([
  /** Malformed request. */
  'invalid',
  /** The batch is unknown or already settled (expired, cancelled, added). */
  'notFound',
  /** The queue does not exist. The batch stays pending. */
  'queueNotFound',
  /** The chosen directory is not usable. The batch stays pending. */
  'directoryUnavailable',
])

export const resolveLinkBatchResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    /** Task ids created (or reused), in request order. */
    created: z.array(z.string().min(1)),
    failed: z.array(
      z.object({
        itemId: itemIdSchema,
        reason: linkBatchItemFailureReasonSchema,
      })
    ),
  }),
  z.object({
    ok: z.literal(false),
    error: z.object({ code: resolveLinkBatchErrorCodeSchema }),
  }),
])

export const linkBatchOutcomeSchema = z.enum(['added', 'cancelled', 'expired'])

/** Payload of `Events.LinkBatchSettled`. Every batch settles exactly once;
 *  `expired` never creates anything. */
export const linkBatchSettledSchema = z.object({
  batchId: z.uuid(),
  outcome: linkBatchOutcomeSchema,
  created: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
})

/**
 * `Commands.OfferLinkBatch`: a batch the renderer itself offers (several
 * pasted links in the web UI, the desktop multi-link paths). It carries no
 * cookies or headers.
 */
export const offerLinkBatchRequestSchema = z
  .object({
    origin: z.enum(['clipboard', 'quick-add']),
    page: linkBatchPageSchema.optional(),
    items: z
      .array(
        z
          .object({
            url: linkUrlSchema,
            text: linkTextSchema.optional(),
            kind: linkBatchItemKindSchema.default('link'),
          })
          .strict()
      )
      .min(1)
      .max(MAX_LINK_BATCH_ITEMS),
  })
  .strict()

/** Where the picker for a new batch appeared. */
export const linkBatchPresentationSchema = z.enum([
  'window',
  'web-dialog',
  'no-client',
])

export const offerLinkBatchErrorCodeSchema = z.enum([
  'invalid',
  /** Too many batches are pending; retry after one settles. */
  'busy',
])

export const offerLinkBatchResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    batchId: z.uuid(),
    presented: linkBatchPresentationSchema,
  }),
  z.object({
    ok: z.literal(false),
    error: z.object({ code: offerLinkBatchErrorCodeSchema }),
  }),
])

/** `Queries.ProbeLinkBatchItems`: size and server file name of pending
 *  items, fetched with the batch's private request context. */
export const probeLinkBatchItemsRequestSchema = z
  .object({
    batchId: z.uuid(),
    itemIds: z.array(itemIdSchema).min(1).max(MAX_LINK_BATCH_PROBE_ITEMS),
  })
  .strict()

/** One entry per known, distinct requested item; `null` when unknown (not
 *  http(s), probe failed, or no header). Unknown batches yield `[]`. */
export const probeLinkBatchItemsResultSchema = z.array(
  z.object({
    itemId: itemIdSchema,
    sizeBytes: z.number().int().nonnegative().nullable(),
    filename: z.string().nullable(),
  })
)

export type LinkBatchOrigin = z.infer<typeof linkBatchOriginSchema>
export type LinkBatchItemKind = z.infer<typeof linkBatchItemKindSchema>
export type LinkBatchSaveMode = z.infer<typeof linkBatchSaveModeSchema>
export type LinkBatchItem = z.infer<typeof linkBatchItemSchema>
export type LinkBatchRequest = z.infer<typeof linkBatchRequestSchema>
export type ResolveLinkBatchRequest = z.infer<
  typeof resolveLinkBatchRequestSchema
>
export type LinkBatchItemFailureReason = z.infer<
  typeof linkBatchItemFailureReasonSchema
>
export type ResolveLinkBatchResult = z.infer<
  typeof resolveLinkBatchResultSchema
>
export type LinkBatchOutcome = z.infer<typeof linkBatchOutcomeSchema>
export type LinkBatchSettled = z.infer<typeof linkBatchSettledSchema>
export type OfferLinkBatchRequest = z.input<typeof offerLinkBatchRequestSchema>
export type LinkBatchPresentation = z.infer<typeof linkBatchPresentationSchema>
export type OfferLinkBatchResult = z.infer<typeof offerLinkBatchResultSchema>
export type ProbeLinkBatchItemsRequest = z.infer<
  typeof probeLinkBatchItemsRequestSchema
>
export type ProbeLinkBatchItemsResult = z.infer<
  typeof probeLinkBatchItemsResultSchema
>
