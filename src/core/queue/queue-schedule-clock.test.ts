import type { QueueSchedule } from '@shared/schemas/download-queue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  computeNextStart,
  computeStopAt,
  isDue,
  scheduleKey,
} from './queue-schedule-clock'

const originalTimezone = process.env.TZ

beforeEach(() => {
  process.env.TZ = 'UTC'
})

afterEach(() => {
  if (originalTimezone === undefined) delete process.env.TZ
  else process.env.TZ = originalTimezone
})

/** Local wall-clock instant. Month is 1-based for readability. */
function local(
  year: number,
  month: number,
  day: number,
  hours = 0,
  minutes = 0
): number {
  return new Date(year, month - 1, day, hours, minutes).getTime()
}

const fresh = { lastScheduleKey: null }

// 2026-10-05 is a Monday.
const daily = (
  patch: Partial<Extract<QueueSchedule, { mode: 'daily' }>> = {}
): QueueSchedule => ({
  mode: 'daily',
  days: [0, 1, 2, 3, 4, 5, 6],
  startTime: '09:00',
  stopTime: '17:00',
  ...patch,
})

describe('none schedules', () => {
  it('never start or stop', () => {
    const now = local(2026, 10, 5, 9)
    expect(computeNextStart({ mode: 'none' }, fresh, now)).toBeNull()
    expect(computeStopAt({ mode: 'none' }, now)).toBeNull()
    expect(isDue({ mode: 'none' }, fresh, now)).toBe(false)
    expect(scheduleKey({ mode: 'none' }, now)).toBeNull()
  })
})

describe('daily schedules', () => {
  it('starts later today, then fires inside the window once', () => {
    const schedule = daily()
    const early = local(2026, 10, 5, 8)
    expect(computeNextStart(schedule, fresh, early)).toBe(local(2026, 10, 5, 9))
    expect(isDue(schedule, fresh, early)).toBe(false)

    const inside = local(2026, 10, 5, 9, 1)
    expect(isDue(schedule, fresh, inside)).toBe(true)
    expect(scheduleKey(schedule, inside)).toBe('daily:2026-10-05T09:00')
    expect(computeStopAt(schedule, inside)).toBe(local(2026, 10, 5, 17))

    const fired = { lastScheduleKey: 'daily:2026-10-05T09:00' }
    expect(isDue(schedule, fired, inside)).toBe(false)
    expect(computeNextStart(schedule, fired, inside)).toBe(
      local(2026, 10, 6, 9)
    )
  })

  it('wraps a stop time past midnight', () => {
    const schedule = daily({ startTime: '22:00', stopTime: '06:00' })
    const start = local(2026, 10, 5, 22)
    expect(computeStopAt(schedule, start)).toBe(local(2026, 10, 6, 6))

    // 02:00 on Tuesday is still inside Monday's window.
    const night = local(2026, 10, 6, 2)
    expect(scheduleKey(schedule, night)).toBe('daily:2026-10-05T22:00')
    expect(isDue(schedule, fresh, night)).toBe(true)
    expect(isDue(schedule, fresh, local(2026, 10, 6, 6))).toBe(false)
  })

  it('filters by weekday', () => {
    // Saturday (6) and Sunday (0) only; 2026-10-05 is a Monday.
    const schedule = daily({ days: [0, 6] })
    const monday = local(2026, 10, 5, 10)
    expect(isDue(schedule, fresh, monday)).toBe(false)
    expect(computeNextStart(schedule, fresh, monday)).toBe(
      local(2026, 10, 10, 9)
    )
    expect(scheduleKey(schedule, local(2026, 10, 10, 10))).toBe(
      'daily:2026-10-10T09:00'
    )
  })

  it('fires a start missed while closed only while the window is open', () => {
    const schedule = daily()
    // Opened at 15:00: the 09:00 start was missed but the window is open.
    expect(isDue(schedule, fresh, local(2026, 10, 5, 15))).toBe(true)
    expect(computeNextStart(schedule, fresh, local(2026, 10, 5, 15))).toBe(
      local(2026, 10, 5, 9)
    )
    // Opened at 18:00: the window closed, wait for tomorrow.
    expect(isDue(schedule, fresh, local(2026, 10, 5, 18))).toBe(false)
    expect(computeNextStart(schedule, fresh, local(2026, 10, 5, 18))).toBe(
      local(2026, 10, 6, 9)
    )
  })

  it('keeps a stop-less daily start due until the end of its day', () => {
    const schedule = daily({ stopTime: null })
    expect(isDue(schedule, fresh, local(2026, 10, 5, 23, 59))).toBe(true)
    // Yesterday's missed start never fires today before today's start.
    expect(isDue(schedule, fresh, local(2026, 10, 6, 8))).toBe(false)
    expect(computeNextStart(schedule, fresh, local(2026, 10, 6, 8))).toBe(
      local(2026, 10, 6, 9)
    )
    expect(computeStopAt(schedule, local(2026, 10, 5, 9))).toBeNull()
  })

  it('stops a queue started before the window at the window end', () => {
    expect(computeStopAt(daily(), local(2026, 10, 5, 7))).toBe(
      local(2026, 10, 5, 17)
    )
  })
})

describe('once schedules', () => {
  const once = (stopTime: string | null = '12:00'): QueueSchedule => ({
    mode: 'once',
    date: '2026-10-05',
    startTime: '10:00',
    stopTime,
  })

  it('starts and stops inside its window', () => {
    const before = local(2026, 10, 5, 9)
    expect(computeNextStart(once(), fresh, before)).toBe(local(2026, 10, 5, 10))
    expect(isDue(once(), fresh, before)).toBe(false)
    expect(isDue(once(), fresh, local(2026, 10, 5, 11))).toBe(true)
    expect(scheduleKey(once(), local(2026, 10, 5, 11))).toBe(
      'once:2026-10-05T10:00'
    )
    expect(computeStopAt(once(), local(2026, 10, 5, 10))).toBe(
      local(2026, 10, 5, 12)
    )
  })

  it('fires a missed start inside the window, then becomes stale', () => {
    expect(isDue(once(), fresh, local(2026, 10, 5, 11, 59))).toBe(true)
    expect(isDue(once(), fresh, local(2026, 10, 5, 12))).toBe(false)
    expect(computeNextStart(once(), fresh, local(2026, 10, 5, 12))).toBeNull()

    const fired = { lastScheduleKey: 'once:2026-10-05T10:00' }
    expect(isDue(once(), fired, local(2026, 10, 5, 11))).toBe(false)
    expect(computeNextStart(once(), fired, local(2026, 10, 5, 9))).toBeNull()
  })

  it('stays due for 24 hours without a stop time', () => {
    expect(isDue(once(null), fresh, local(2026, 10, 6, 9, 59))).toBe(true)
    expect(isDue(once(null), fresh, local(2026, 10, 6, 10))).toBe(false)
  })
})

describe('daylight saving time', () => {
  beforeEach(() => {
    process.env.TZ = 'America/New_York'
  })

  it('rolls a start inside the spring-forward gap forward', () => {
    // 2026-03-08 02:00 EST jumps to 03:00 EDT; 02:30 does not exist.
    const schedule = daily({ startTime: '02:30', stopTime: '05:00' })
    const next = computeNextStart(schedule, fresh, local(2026, 3, 8, 0))
    expect(next).not.toBeNull()
    const start = new Date(next as number)
    expect(start.getDate()).toBe(8)
    expect(start.getHours()).toBe(3)
    expect(start.getMinutes()).toBe(30)
    expect(computeStopAt(schedule, next as number)).toBe(local(2026, 3, 8, 5))
  })

  it('keeps one occurrence per day across the transition', () => {
    const schedule = daily({ startTime: '09:00', stopTime: null })
    const saturday = local(2026, 3, 7, 9)
    const sunday = local(2026, 3, 8, 9)
    // The calendar day of the transition is only 23 hours long.
    expect(sunday - saturday).toBe(23 * 60 * 60 * 1000)
    expect(scheduleKey(schedule, sunday)).toBe('daily:2026-03-08T09:00')
    expect(scheduleKey(schedule, local(2026, 3, 7, 23, 59))).toBe(
      'daily:2026-03-07T09:00'
    )
    expect(scheduleKey(schedule, sunday - 1)).toBeNull()
  })
})
