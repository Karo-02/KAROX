import { z } from 'zod'
import { DIRECTORY_PREFERENCES_PATH_LIMIT } from './directory-preferences'
import { MAX_TASK_DESCRIPTION_LENGTH, queueIdSchema } from './download-queue'
import { MAX_DOWNLOAD_URL_BYTES } from './download-source'

const MAX_CAPTURE_HEADER_LENGTH = 8192
const MAX_CAPTURE_FILENAME_LENGTH = 1024
const MAX_CAPTURE_TITLE_LENGTH = 1024

const captureUrlSchema = z.string().min(1).max(MAX_DOWNLOAD_URL_BYTES)
const captureHeaderSchema = z.string().max(MAX_CAPTURE_HEADER_LENGTH)
const captureDirectorySchema = z
  .string()
  .min(1)
  .max(DIRECTORY_PREFERENCES_PATH_LIMIT)

/**
 * A browser download waiting for the user's decision. Payload of
 * `Events.DownloadCaptureRequested` and an item of
 * `Queries.ListPendingDownloadCaptures`.
 */
export const downloadCaptureRequestSchema = z.object({
  captureId: z.uuid(),
  source: z.literal('browser'),
  url: captureUrlSchema,
  referer: captureHeaderSchema.optional(),
  suggestedName: z.string().max(MAX_CAPTURE_FILENAME_LENGTH),
  saveDir: captureDirectorySchema,
  sizeBytes: z.number().int().nonnegative().nullable(),
  queueId: queueIdSchema,
  pageTitle: z.string().max(MAX_CAPTURE_TITLE_LENGTH).optional(),
  /** Epoch milliseconds. */
  createdAt: z.number().int().nonnegative(),
})
export const pendingDownloadCapturesSchema = z.array(
  downloadCaptureRequestSchema
)

export const downloadCaptureActionSchema = z.enum(['start', 'later', 'cancel'])

/** The user's decision with optional overrides of the captured values. */
export const resolveDownloadCaptureRequestSchema = z
  .object({
    captureId: z.uuid(),
    action: downloadCaptureActionSchema,
    saveDir: captureDirectorySchema.optional(),
    filename: z.string().min(1).max(MAX_CAPTURE_FILENAME_LENGTH).optional(),
    queueId: queueIdSchema.optional(),
    description: z.string().max(MAX_TASK_DESCRIPTION_LENGTH).optional(),
  })
  .strict()

/** `ok` is false when the capture is unknown or already settled. */
export const resolveDownloadCaptureResultSchema = z.object({
  ok: z.boolean(),
  taskId: z.string().min(1).optional(),
})

export const downloadCaptureOutcomeSchema = z.enum([
  'started',
  'queued',
  'cancelled',
  'expired',
])
/** Payload of `Events.DownloadCaptureSettled`. */
export const downloadCaptureSettledSchema = z.object({
  captureId: z.uuid(),
  outcome: downloadCaptureOutcomeSchema,
})

export const probeDownloadUrlRequestSchema = z
  .object({
    url: captureUrlSchema,
    referer: captureHeaderSchema.optional(),
    userAgent: captureHeaderSchema.optional(),
    cookie: captureHeaderSchema.optional(),
  })
  .strict()

export const probeDownloadUrlResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    filename: z.string().nullable(),
    sizeBytes: z.number().int().nonnegative().nullable(),
    resumable: z.boolean(),
  }),
  z.object({ ok: z.literal(false) }),
])

export type DownloadCaptureRequest = z.infer<
  typeof downloadCaptureRequestSchema
>
export type DownloadCaptureAction = z.infer<typeof downloadCaptureActionSchema>
export type ResolveDownloadCaptureRequest = z.infer<
  typeof resolveDownloadCaptureRequestSchema
>
export type ResolveDownloadCaptureResult = z.infer<
  typeof resolveDownloadCaptureResultSchema
>
export type DownloadCaptureOutcome = z.infer<
  typeof downloadCaptureOutcomeSchema
>
export type DownloadCaptureSettled = z.infer<
  typeof downloadCaptureSettledSchema
>
export type ProbeDownloadUrlRequest = z.infer<
  typeof probeDownloadUrlRequestSchema
>
export type ProbeDownloadUrlResult = z.infer<
  typeof probeDownloadUrlResultSchema
>
