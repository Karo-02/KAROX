import {
  type DownloadQueueConfig,
  type DownloadQueueConfigInput,
  type QueueIcon,
  type QueuePowerAction,
  type QueueSchedule,
  updateQueueRequestSchema,
} from '@shared/schemas/download-queue'
import { z } from 'zod'

export type QueueScheduleMode = QueueSchedule['mode']

/**
 * Flat editing shape of a queue's configuration. Optional values use the empty
 * string (`stopTime`, `openPath`) so every field stays a controlled input.
 */
export interface QueueFormValues {
  name: string
  icon: QueueIcon
  maxConcurrent: number
  retries: number
  /** Bytes per second; 0 means unlimited. */
  speedLimit: number
  scheduleMode: QueueScheduleMode
  /** Local calendar date, `YYYY-MM-DD`. */
  date: string
  startTime: string
  stopTime: string
  /** 0 = Sunday … 6 = Saturday. */
  days: number[]
  startOnAppStartup: boolean
  openPath: string
  power: QueuePowerAction
}

export type QueuePatch = Partial<
  Pick<
    DownloadQueueConfigInput,
    | 'name'
    | 'icon'
    | 'maxConcurrent'
    | 'retries'
    | 'speedLimit'
    | 'schedule'
    | 'startOnAppStartup'
    | 'postActions'
  >
>

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]

const SCHEDULE_FIELDS = [
  'scheduleMode',
  'date',
  'startTime',
  'stopTime',
  'days',
] as const
const POST_ACTION_FIELDS = ['openPath', 'power'] as const
const PLAIN_FIELDS = [
  'icon',
  'maxConcurrent',
  'retries',
  'speedLimit',
  'startOnAppStartup',
] as const

/** Today in the local time zone as `YYYY-MM-DD`. */
export function localIsoDate(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

export function valuesFromConfig(
  config: DownloadQueueConfig,
  today: string = localIsoDate()
): QueueFormValues {
  const { schedule } = config
  return {
    name: config.name ?? '',
    icon: config.icon,
    maxConcurrent: config.maxConcurrent,
    retries: config.retries,
    speedLimit: config.speedLimit,
    scheduleMode: schedule.mode,
    date: schedule.mode === 'once' ? schedule.date : today,
    startTime: schedule.mode === 'none' ? '00:00' : schedule.startTime,
    stopTime: schedule.mode === 'none' ? '' : (schedule.stopTime ?? ''),
    days: schedule.mode === 'daily' ? [...schedule.days] : [...ALL_DAYS],
    startOnAppStartup: config.startOnAppStartup,
    openPath: config.postActions.openPath ?? '',
    power: config.postActions.power,
  }
}

function scheduleFromValues(values: QueueFormValues): QueueSchedule {
  const stopTime = values.stopTime === '' ? null : values.stopTime
  if (values.scheduleMode === 'once') {
    return {
      mode: 'once',
      date: values.date,
      startTime: values.startTime,
      stopTime,
    }
  }
  if (values.scheduleMode === 'daily') {
    return {
      mode: 'daily',
      days: [...values.days].sort((a, b) => a - b),
      startTime: values.startTime,
      stopTime,
    }
  }
  return { mode: 'none' }
}

type DirtyMap = Partial<Record<keyof QueueFormValues, unknown>>

const isDirty = (dirty: DirtyMap, key: keyof QueueFormValues) =>
  Boolean(dirty[key])

/**
 * The wire patch for the changed fields only. The schedule and the post
 * actions travel as whole objects because the host replaces them atomically.
 * `includeName` is false for the builtin queue, whose name is not editable.
 */
export function buildQueuePatch(
  values: QueueFormValues,
  dirty: DirtyMap,
  includeName: boolean
): QueuePatch {
  const patch: QueuePatch = {}
  if (includeName && isDirty(dirty, 'name')) patch.name = values.name.trim()
  for (const key of PLAIN_FIELDS) {
    if (isDirty(dirty, key)) Object.assign(patch, { [key]: values[key] })
  }
  if (SCHEDULE_FIELDS.some((key) => isDirty(dirty, key))) {
    patch.schedule = scheduleFromValues(values)
  }
  if (POST_ACTION_FIELDS.some((key) => isDirty(dirty, key))) {
    patch.postActions = {
      openPath: values.openPath.trim() === '' ? null : values.openPath.trim(),
      power: values.power,
    }
  }
  return patch
}

const PLAIN_FIELD_SET: Record<string, true> = {
  name: true,
  icon: true,
  maxConcurrent: true,
  retries: true,
  speedLimit: true,
  startOnAppStartup: true,
}

function fieldOfIssue(path: readonly PropertyKey[]): keyof QueueFormValues {
  const [head, child] = path
  if (head === 'schedule') {
    return child === 'date' ||
      child === 'startTime' ||
      child === 'stopTime' ||
      child === 'days'
      ? child
      : 'scheduleMode'
  }
  if (head === 'postActions') return child === 'power' ? 'power' : 'openPath'
  return typeof head === 'string' && PLAIN_FIELD_SET[head]
    ? (head as keyof QueueFormValues)
    : 'name'
}

/**
 * Resolver schema. The constraints come from the shared update-request
 * schema: the form builds the full patch it would send and maps the
 * contract's issues back to form fields.
 */
export function createQueueFormSchema(options: {
  builtin: boolean
  /** Localized text shown for every rejected field. */
  message: string
}) {
  return z.custom<QueueFormValues>().superRefine((values, ctx) => {
    const every = Object.fromEntries(
      [...PLAIN_FIELDS, 'name', ...SCHEDULE_FIELDS, ...POST_ACTION_FIELDS].map(
        (key) => [key, true]
      )
    )
    const patch = buildQueuePatch(values, every, !options.builtin)
    const parsed = updateQueueRequestSchema.shape.patch.safeParse(patch)
    if (parsed.success) return
    for (const issue of parsed.error.issues) {
      ctx.addIssue({
        code: 'custom',
        path: [fieldOfIssue(issue.path)],
        message: options.message,
      })
    }
  })
}
