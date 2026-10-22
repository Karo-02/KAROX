import { z } from 'zod'
import { DIRECTORY_PREFERENCES_PATH_LIMIT } from './directory-preferences'
import { settingsInputObject } from './settings-input'

/** The builtin queue every task belongs to unless assigned elsewhere. */
export const MAIN_QUEUE_ID = 'main'
export const MAX_QUEUES = 32
export const MAX_QUEUE_ID_LENGTH = 64
export const MAX_QUEUE_NAME_LENGTH = 64
export const MAX_QUEUE_CONCURRENT = 32
export const MAX_QUEUE_RETRIES = 10
export const MAX_QUEUE_OPEN_PATH_LENGTH = 4096
export const MAX_QUEUE_BULK_TASKS = 5000
export const MAX_TASK_DESCRIPTION_LENGTH = 4096

export const QUEUE_ICONS = [
  'default',
  'scheduled',
  'periodic',
  'night',
  'limited',
  'priority',
  'archive',
] as const
export const queueIconSchema = z.enum(QUEUE_ICONS)

export const queueIdSchema = z.string().min(1).max(MAX_QUEUE_ID_LENGTH)
const taskIdSchema = z.string().min(1)
const queueNameSchema = z.string().trim().min(1).max(MAX_QUEUE_NAME_LENGTH)
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
/** A calendar date in the host's local time zone. */
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const weekdays = z
  .array(z.number().int().min(0).max(6))
  .min(1)
  .max(7)
  .refine((days) => new Set(days).size === days.length)

/** `days` uses 0 = Sunday … 6 = Saturday, like `Date.prototype.getDay()`. */
export const queueScheduleSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('none') }).strict(),
  z
    .object({
      mode: z.literal('once'),
      date: isoDate,
      startTime: hhmm,
      stopTime: hhmm.nullable(),
    })
    .strict(),
  z
    .object({
      mode: z.literal('daily'),
      days: weekdays,
      startTime: hhmm,
      stopTime: hhmm.nullable(),
    })
    .strict(),
])

export const queuePowerActionSchema = z.enum([
  'none',
  'quit',
  'sleep',
  'shutdown',
])

export const queuePostActionsSchema = z.object({
  openPath: z
    .string()
    .min(1)
    .max(MAX_QUEUE_OPEN_PATH_LENGTH)
    .nullable()
    .catch(null),
  power: queuePowerActionSchema.catch('none'),
})

/** Persisted queue configuration. Every field recovers to its default. */
export const downloadQueueConfigSchema = z.object({
  /** `null` only for the builtin queue, whose name is localized. */
  name: queueNameSchema.nullable().catch(null),
  icon: queueIconSchema.catch('default'),
  maxConcurrent: z.number().int().min(1).max(MAX_QUEUE_CONCURRENT).catch(3),
  schedule: queueScheduleSchema.catch({ mode: 'none' }),
  startOnAppStartup: z.boolean().catch(false),
  retries: z.number().int().min(0).max(MAX_QUEUE_RETRIES).catch(0),
  /** Bytes per second for the whole queue; 0 means unlimited. */
  speedLimit: z.number().int().nonnegative().catch(0),
  postActions: queuePostActionsSchema.catch({ openPath: null, power: 'none' }),
  defaultSaveDir: z
    .string()
    .min(1)
    .max(DIRECTORY_PREFERENCES_PATH_LIMIT)
    .nullable()
    .catch(null),
})
export const DEFAULT_QUEUE_CONFIG = downloadQueueConfigSchema.parse({})

export const queueRuntimeSchema = z.object({
  running: z.boolean().catch(false),
  startedBy: z.enum(['user', 'schedule', 'startup']).nullable().catch(null),
  /** Epoch milliseconds. */
  scheduledStopAt: z.number().int().nullable().catch(null),
  /** Identifies the schedule occurrence that last fired. */
  lastScheduleKey: z.string().nullable().catch(null),
})
export const DEFAULT_QUEUE_RUNTIME = queueRuntimeSchema.parse({})

export const queueEntryStateSchema = z.enum(['waiting', 'released', 'manual'])
export const queueEntrySchema = z.object({
  taskId: taskIdSchema,
  queueId: queueIdSchema,
  position: z.number().int(),
  state: queueEntryStateSchema,
  attempts: z.number().int().nonnegative(),
})

export const downloadQueueViewSchema = z.object({
  id: queueIdSchema,
  builtin: z.boolean(),
  order: z.number().int(),
  config: downloadQueueConfigSchema,
  runtime: queueRuntimeSchema,
  nextStartAt: z.number().int().nullable(),
  nextStopAt: z.number().int().nullable(),
})

export const queueHostCapabilitiesSchema = z.object({
  powerActions: z.array(queuePowerActionSchema.exclude(['none'])),
  openPath: z.boolean(),
})

export const queuesSnapshotSchema = z.object({
  revision: z.number().int().nonnegative(),
  queues: z.array(downloadQueueViewSchema),
  entries: z.array(queueEntrySchema),
  capabilities: queueHostCapabilitiesSchema,
})

// ── Requests: invalid input is rejected, never silently defaulted ──

const queuePostActionsInputSchema = settingsInputObject(
  queuePostActionsSchema
).strict()

/** Writable configuration fields without recovery defaults. */
export const downloadQueueConfigInputSchema = settingsInputObject(
  downloadQueueConfigSchema
)
  .extend({ postActions: queuePostActionsInputSchema })
  .strict()

/** Writable runtime state without recovery defaults. */
export const queueRuntimeInputSchema =
  settingsInputObject(queueRuntimeSchema).strict()

export const createQueueRequestSchema = downloadQueueConfigInputSchema
  .partial()
  .extend({ name: queueNameSchema })
  .strict()

export const updateQueueRequestSchema = z
  .object({
    queueId: queueIdSchema,
    patch: downloadQueueConfigInputSchema
      .partial()
      .extend({ name: queueNameSchema.optional() })
      .strict(),
  })
  .strict()

export const queueIdRequestSchema = z
  .object({ queueId: queueIdSchema })
  .strict()

const bulkTaskIdsSchema = z.array(taskIdSchema).min(1).max(MAX_QUEUE_BULK_TASKS)

export const assignTasksToQueueRequestSchema = z
  .object({
    taskIds: bulkTaskIdsSchema,
    queueId: queueIdSchema,
    hold: z.boolean().optional(),
  })
  .strict()

export const queueMoveDirectionSchema = z.enum(['up', 'down', 'top', 'bottom'])
export const moveQueueEntriesRequestSchema = z
  .object({
    taskIds: bulkTaskIdsSchema,
    direction: queueMoveDirectionSchema,
  })
  .strict()

/** Moves the tasks back to the Main queue. */
export const removeTasksFromQueueRequestSchema = z
  .object({ taskIds: bulkTaskIdsSchema })
  .strict()

/** An empty description deletes the stored one. */
export const setTaskDescriptionRequestSchema = z
  .object({
    taskId: taskIdSchema,
    description: z.string().max(MAX_TASK_DESCRIPTION_LENGTH),
  })
  .strict()

export const taskDescriptionRequestSchema = z
  .object({ taskId: taskIdSchema })
  .strict()
export const taskDescriptionResultSchema = z.object({
  description: z.string().max(MAX_TASK_DESCRIPTION_LENGTH),
})

export const pickOpenPathRequestSchema = z
  .object({ kind: z.enum(['file', 'directory']) })
  .strict()
/** The chosen absolute path, or `null` when cancelled or unsupported. */
export const pickOpenPathResultSchema = z.string().min(1).nullable()

// ── Results and events ──

export const queueErrorCodeSchema = z.enum([
  'notFound',
  'builtinImmutable',
  'nameTaken',
  /** The name is the Main queue's label in a shipped locale. */
  'nameReserved',
  'limitReached',
  'invalid',
  'unsupportedAction',
  'invalidDirectory',
  'unavailable',
])

const queueFailureSchema = z
  .object({
    ok: z.literal(false),
    error: z.object({ code: queueErrorCodeSchema }).strict(),
  })
  .strict()

export const queueCommandResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), snapshot: queuesSnapshotSchema }).strict(),
  queueFailureSchema,
])

export const setTaskDescriptionResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }).strict(),
  queueFailureSchema,
])

/** Payload of `Events.QueueCompleted`; `name` is `null` for the builtin queue. */
export const queueCompletedPayloadSchema = z.object({
  queueId: queueIdSchema,
  name: z.string().nullable(),
})

export type QueueIcon = z.infer<typeof queueIconSchema>
export type QueueSchedule = z.infer<typeof queueScheduleSchema>
export type QueuePowerAction = z.infer<typeof queuePowerActionSchema>
export type QueuePostActions = z.infer<typeof queuePostActionsSchema>
export type DownloadQueueConfig = z.infer<typeof downloadQueueConfigSchema>
export type DownloadQueueConfigInput = z.infer<
  typeof downloadQueueConfigInputSchema
>
export type QueueRuntime = z.infer<typeof queueRuntimeSchema>
export type QueueRuntimeInput = z.infer<typeof queueRuntimeInputSchema>
export type QueueEntryState = z.infer<typeof queueEntryStateSchema>
export type QueueEntry = z.infer<typeof queueEntrySchema>
export type DownloadQueueView = z.infer<typeof downloadQueueViewSchema>
export type QueueHostCapabilities = z.infer<typeof queueHostCapabilitiesSchema>
export type QueuesSnapshot = z.infer<typeof queuesSnapshotSchema>
export type CreateQueueRequest = z.infer<typeof createQueueRequestSchema>
export type UpdateQueueRequest = z.infer<typeof updateQueueRequestSchema>
export type QueueIdRequest = z.infer<typeof queueIdRequestSchema>
export type AssignTasksToQueueRequest = z.infer<
  typeof assignTasksToQueueRequestSchema
>
export type QueueMoveDirection = z.infer<typeof queueMoveDirectionSchema>
export type MoveQueueEntriesRequest = z.infer<
  typeof moveQueueEntriesRequestSchema
>
export type RemoveTasksFromQueueRequest = z.infer<
  typeof removeTasksFromQueueRequestSchema
>
export type SetTaskDescriptionRequest = z.infer<
  typeof setTaskDescriptionRequestSchema
>
export type TaskDescriptionRequest = z.infer<
  typeof taskDescriptionRequestSchema
>
export type TaskDescriptionResult = z.infer<typeof taskDescriptionResultSchema>
export type PickOpenPathRequest = z.infer<typeof pickOpenPathRequestSchema>
export type PickOpenPathResult = z.infer<typeof pickOpenPathResultSchema>
export type QueueErrorCode = z.infer<typeof queueErrorCodeSchema>
export type QueueCommandResult = z.infer<typeof queueCommandResultSchema>
export type SetTaskDescriptionResult = z.infer<
  typeof setTaskDescriptionResultSchema
>
export type QueueCompletedPayload = z.infer<typeof queueCompletedPayloadSchema>
