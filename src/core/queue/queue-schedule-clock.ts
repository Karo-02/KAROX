import type {
  QueueRuntime,
  QueueSchedule,
} from '@shared/schemas/download-queue'

/**
 * Pure local-time math for download-queue schedules.
 *
 * Times are interpreted in the host's local time zone (the container `TZ`
 * for the Docker server). Dates are built with `new Date(y, m, d, h, mi)`,
 * so a wall-clock time that does not exist on a daylight-saving transition
 * day rolls forward to the first valid instant (02:30 becomes 03:30), and an
 * ambiguous time resolves to its first occurrence.
 *
 * An occurrence is one scheduled run: its start, its optional stop, and a key
 * that identifies it in `QueueRuntime.lastScheduleKey` so it fires once. The
 * key includes the start time, so moving a schedule's start time creates a
 * new occurrence even on a day whose earlier occurrence already fired.
 * An occurrence is due while `start <= now < dueUntil`: until its stop time,
 * or without one, until 24 hours after its start (`once`) or until the end
 * of its calendar day (`daily`, so yesterday's start never fires today).
 * This lets a start missed while the app was closed still fire while its
 * window is open.
 */

/** How long a `once` occurrence without a stop time stays due. */
export const MISSED_START_GRACE_MS = 24 * 60 * 60 * 1000

/** Daily occurrences are searched this many days back and ahead. */
const DAILY_LOOKBEHIND_DAYS = 2
const DAILY_LOOKAHEAD_DAYS = 8

export interface ScheduleOccurrence {
  key: string
  start: number
  /** Scheduled stop instant, or `null` when the schedule has no stop time. */
  stop: number | null
  /** End of the window in which a missed start still fires. */
  dueUntil: number
}

interface LocalDate {
  year: number
  /** Zero-based month, like `Date.prototype.getMonth()`. */
  month: number
  day: number
}

function parseTime(hhmm: string): { hours: number; minutes: number } {
  const [hours, minutes] = hhmm.split(':')
  return { hours: Number(hours), minutes: Number(minutes) }
}

function toMinutes(hhmm: string): number {
  const { hours, minutes } = parseTime(hhmm)
  return hours * 60 + minutes
}

function parseDate(isoDate: string): LocalDate {
  const [year, month, day] = isoDate.split('-')
  return { year: Number(year), month: Number(month) - 1, day: Number(day) }
}

/** Normalizes day overflow (for example the 32nd) through the Date API. */
function addDays(date: LocalDate, days: number): LocalDate {
  const value = new Date(date.year, date.month, date.day + days, 12, 0)
  return {
    year: value.getFullYear(),
    month: value.getMonth(),
    day: value.getDate(),
  }
}

function localDateOf(epochMs: number): LocalDate {
  const value = new Date(epochMs)
  return {
    year: value.getFullYear(),
    month: value.getMonth(),
    day: value.getDate(),
  }
}

function weekday(date: LocalDate): number {
  return new Date(date.year, date.month, date.day, 12, 0).getDay()
}

function formatDate(date: LocalDate): string {
  const month = String(date.month + 1).padStart(2, '0')
  const day = String(date.day).padStart(2, '0')
  return `${String(date.year).padStart(4, '0')}-${month}-${day}`
}

function at(date: LocalDate, hhmm: string): number {
  const { hours, minutes } = parseTime(hhmm)
  return new Date(date.year, date.month, date.day, hours, minutes).getTime()
}

/** The stop instant for an occurrence starting on `date`. A stop time at or
 *  before the start time belongs to the following day (wraps past midnight). */
function stopFor(
  date: LocalDate,
  startTime: string,
  stopTime: string | null
): number | null {
  if (stopTime === null) return null
  const wraps = toMinutes(stopTime) <= toMinutes(startTime)
  return at(wraps ? addDays(date, 1) : date, stopTime)
}

/**
 * Occurrences whose start falls between two days before and eight days
 * after `now`'s local date, in start order. `none` has none; `once` has at
 * most one.
 */
export function listOccurrences(
  schedule: QueueSchedule,
  now: number
): ScheduleOccurrence[] {
  switch (schedule.mode) {
    case 'none':
      return []
    case 'once': {
      const date = parseDate(schedule.date)
      const start = at(date, schedule.startTime)
      const stop = stopFor(date, schedule.startTime, schedule.stopTime)
      return [
        {
          key: `once:${schedule.date}T${schedule.startTime}`,
          start,
          stop,
          dueUntil: stop ?? start + MISSED_START_GRACE_MS,
        },
      ]
    }
    case 'daily': {
      const today = localDateOf(now)
      const days = new Set(schedule.days)
      const occurrences: ScheduleOccurrence[] = []
      for (
        let offset = -DAILY_LOOKBEHIND_DAYS;
        offset <= DAILY_LOOKAHEAD_DAYS;
        offset++
      ) {
        const date = addDays(today, offset)
        if (!days.has(weekday(date))) continue
        const stop = stopFor(date, schedule.startTime, schedule.stopTime)
        occurrences.push({
          key: `daily:${formatDate(date)}T${schedule.startTime}`,
          start: at(date, schedule.startTime),
          stop,
          dueUntil: stop ?? at(addDays(date, 1), '00:00'),
        })
      }
      return occurrences
    }
  }
}

/** The occurrence whose window contains `now`, fired or not. When windows
 *  overlap, the most recently started one wins. */
export function currentOccurrence(
  schedule: QueueSchedule,
  now: number
): ScheduleOccurrence | null {
  let found: ScheduleOccurrence | null = null
  for (const occurrence of listOccurrences(schedule, now)) {
    if (occurrence.start <= now && now < occurrence.dueUntil) {
      found = occurrence
    }
  }
  return found
}

/** Key of the occurrence whose window contains `now`, or `null`. */
export function scheduleKey(
  schedule: QueueSchedule,
  now: number
): string | null {
  return currentOccurrence(schedule, now)?.key ?? null
}

/** The open occurrence that has not fired yet, if any. */
export function dueOccurrence(
  schedule: QueueSchedule,
  runtime: Pick<QueueRuntime, 'lastScheduleKey'>,
  now: number
): ScheduleOccurrence | null {
  const occurrence = currentOccurrence(schedule, now)
  if (!occurrence || occurrence.key === runtime.lastScheduleKey) return null
  return occurrence
}

export function isDue(
  schedule: QueueSchedule,
  runtime: Pick<QueueRuntime, 'lastScheduleKey'>,
  now: number
): boolean {
  return dueOccurrence(schedule, runtime, now) !== null
}

/**
 * The next instant the schedule wants to start the queue: the start of a
 * due occurrence (which may be in the past), otherwise the earliest future
 * start that has not fired. `null` when nothing is scheduled.
 */
export function computeNextStart(
  schedule: QueueSchedule,
  runtime: Pick<QueueRuntime, 'lastScheduleKey'>,
  now: number
): number | null {
  const due = dueOccurrence(schedule, runtime, now)
  if (due) return due.start
  for (const occurrence of listOccurrences(schedule, now)) {
    if (occurrence.start > now && occurrence.key !== runtime.lastScheduleKey) {
      return occurrence.start
    }
  }
  return null
}

/**
 * When a queue started at `startedAt` should stop: the stop instant of the
 * occurrence whose window contains `startedAt`, or else of the next
 * occurrence. A queue started before a scheduled window therefore runs
 * through that window and stops with it. `null` when the schedule has no
 * stop time or no remaining occurrence.
 */
export function computeStopAt(
  schedule: QueueSchedule,
  startedAt: number
): number | null {
  const containing = currentOccurrence(schedule, startedAt)
  if (containing) return containing.stop
  for (const occurrence of listOccurrences(schedule, startedAt)) {
    if (occurrence.start > startedAt) return occurrence.stop
  }
  return null
}
