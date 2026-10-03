import {
  DEFAULT_QUEUE_CONFIG,
  type DownloadQueueConfig,
} from '@shared/schemas/download-queue'
import { describe, expect, it } from 'vitest'
import {
  buildQueuePatch,
  createQueueFormSchema,
  localIsoDate,
  type QueueFormValues,
  valuesFromConfig,
} from './queue-form'

const TODAY = '2030-02-03'

function config(overrides: Partial<DownloadQueueConfig> = {}) {
  return { ...DEFAULT_QUEUE_CONFIG, name: 'Night run', ...overrides }
}

function values(overrides: Partial<QueueFormValues> = {}): QueueFormValues {
  return { ...valuesFromConfig(config(), TODAY), ...overrides }
}

describe('localIsoDate', () => {
  it('formats the local calendar date with zero padding', () => {
    expect(localIsoDate(new Date(2030, 0, 5, 23, 59))).toBe('2030-01-05')
  })
})

describe('valuesFromConfig', () => {
  it('maps the defaults to editable values', () => {
    expect(valuesFromConfig(DEFAULT_QUEUE_CONFIG, TODAY)).toEqual({
      name: '',
      icon: 'default',
      maxConcurrent: 3,
      retries: 0,
      speedLimit: 0,
      scheduleMode: 'none',
      date: TODAY,
      startTime: '00:00',
      stopTime: '',
      days: [0, 1, 2, 3, 4, 5, 6],
      startOnAppStartup: false,
      openPath: '',
      power: 'none',
    })
  })

  it('reads each schedule mode', () => {
    expect(
      valuesFromConfig(
        config({
          schedule: {
            mode: 'once',
            date: '2031-04-05',
            startTime: '08:00',
            stopTime: '09:30',
          },
        }),
        TODAY
      )
    ).toMatchObject({
      scheduleMode: 'once',
      date: '2031-04-05',
      startTime: '08:00',
      stopTime: '09:30',
    })
    expect(
      valuesFromConfig(
        config({
          schedule: {
            mode: 'daily',
            days: [1, 5],
            startTime: '22:00',
            stopTime: null,
          },
          postActions: { openPath: '/tmp/x', power: 'sleep' },
        }),
        TODAY
      )
    ).toMatchObject({
      scheduleMode: 'daily',
      days: [1, 5],
      stopTime: '',
      openPath: '/tmp/x',
      power: 'sleep',
    })
  })
})

describe('buildQueuePatch', () => {
  it('is empty when nothing is dirty', () => {
    expect(buildQueuePatch(values(), {}, true)).toEqual({})
  })

  it('includes only the dirty plain fields', () => {
    expect(
      buildQueuePatch(
        values({ retries: 2, maxConcurrent: 5, speedLimit: 1000 }),
        { retries: true, speedLimit: true },
        true
      )
    ).toEqual({ retries: 2, speedLimit: 1000 })
  })

  it('trims the name and leaves it out for the builtin queue', () => {
    expect(
      buildQueuePatch(values({ name: '  Weekend ' }), { name: true }, true)
    ).toEqual({ name: 'Weekend' })
    expect(
      buildQueuePatch(values({ name: 'x' }), { name: true }, false)
    ).toEqual({})
  })

  it('sends the schedule whole, sorted, and with a null stop time', () => {
    expect(
      buildQueuePatch(
        values({ scheduleMode: 'daily', days: [5, 1], startTime: '07:15' }),
        { scheduleMode: true },
        true
      )
    ).toEqual({
      schedule: {
        mode: 'daily',
        days: [1, 5],
        startTime: '07:15',
        stopTime: null,
      },
    })
    expect(
      buildQueuePatch(
        values({
          scheduleMode: 'once',
          date: '2031-01-01',
          startTime: '01:00',
          stopTime: '02:00',
        }),
        { stopTime: true },
        true
      )
    ).toEqual({
      schedule: {
        mode: 'once',
        date: '2031-01-01',
        startTime: '01:00',
        stopTime: '02:00',
      },
    })
    expect(
      buildQueuePatch(
        values({ scheduleMode: 'none' }),
        { scheduleMode: true },
        true
      )
    ).toEqual({ schedule: { mode: 'none' } })
  })

  it('sends both post actions together and turns an empty path into null', () => {
    expect(
      buildQueuePatch(values({ power: 'quit' }), { power: true }, true)
    ).toEqual({ postActions: { openPath: null, power: 'quit' } })
    expect(
      buildQueuePatch(
        values({ openPath: ' /tmp/a.txt ', power: 'none' }),
        { openPath: true },
        true
      )
    ).toEqual({ postActions: { openPath: '/tmp/a.txt', power: 'none' } })
  })
})

describe('createQueueFormSchema', () => {
  const schema = (builtin = false) =>
    createQueueFormSchema({ builtin, message: 'invalid' })

  function fieldsWithErrors(input: QueueFormValues, builtin = false) {
    const result = schema(builtin).safeParse(input)
    if (result.success) return []
    return result.error.issues.map((issue) => String(issue.path[0]))
  }

  it('accepts the values of a persisted configuration', () => {
    expect(schema().safeParse(values()).success).toBe(true)
    expect(schema(true).safeParse(values({ name: '' })).success).toBe(true)
  })

  it('rejects an empty name for a custom queue only', () => {
    expect(fieldsWithErrors(values({ name: '  ' }))).toEqual(['name'])
    expect(fieldsWithErrors(values({ name: '' }), true)).toEqual([])
  })

  it('maps contract violations to their form fields', () => {
    expect(fieldsWithErrors(values({ maxConcurrent: 99 }))).toEqual([
      'maxConcurrent',
    ])
    expect(fieldsWithErrors(values({ retries: -1 }))).toEqual(['retries'])
    expect(
      fieldsWithErrors(values({ scheduleMode: 'daily', days: [] }))
    ).toEqual(['days'])
    expect(
      fieldsWithErrors(values({ scheduleMode: 'once', date: '' }))
    ).toEqual(['date'])
    expect(
      fieldsWithErrors(values({ scheduleMode: 'daily', startTime: '' }))
    ).toEqual(['startTime'])
    expect(
      fieldsWithErrors(values({ scheduleMode: 'daily', stopTime: '25:99' }))
    ).toEqual(['stopTime'])
  })

  it('carries the localized message on each issue', () => {
    const result = schema().safeParse(values({ retries: -1 }))
    expect(
      result.success ? [] : result.error.issues.map((i) => i.message)
    ).toEqual(['invalid'])
  })
})
