import { describe, expect, it } from 'vitest'
import {
  assignTasksToQueueRequestSchema,
  createQueueRequestSchema,
  DEFAULT_QUEUE_CONFIG,
  DEFAULT_QUEUE_RUNTIME,
  downloadQueueConfigSchema,
  MAX_QUEUE_BULK_TASKS,
  moveQueueEntriesRequestSchema,
  pickOpenPathRequestSchema,
  queueCommandResultSchema,
  queueHostCapabilitiesSchema,
  queueIdRequestSchema,
  queueRuntimeSchema,
  queueScheduleSchema,
  queuesSnapshotSchema,
  removeTasksFromQueueRequestSchema,
  setTaskDescriptionRequestSchema,
  setTaskDescriptionResultSchema,
  updateQueueRequestSchema,
} from './download-queue'

describe('downloadQueueConfigSchema', () => {
  it('derives defaults from parse({})', () => {
    expect(DEFAULT_QUEUE_CONFIG).toEqual({
      name: null,
      icon: 'default',
      maxConcurrent: 3,
      schedule: { mode: 'none' },
      startOnAppStartup: false,
      retries: 0,
      speedLimit: 0,
      postActions: { openPath: null, power: 'none' },
      defaultSaveDir: null,
    })
    expect(DEFAULT_QUEUE_RUNTIME).toEqual({
      running: false,
      startedBy: null,
      scheduledStopAt: null,
      lastScheduleKey: null,
    })
    expect(queueRuntimeSchema.parse({ running: 'yes' })).toEqual(
      DEFAULT_QUEUE_RUNTIME
    )
  })

  it('recovers each invalid persisted field independently', () => {
    expect(
      downloadQueueConfigSchema.parse({
        name: '  Night  ',
        icon: 'rocket',
        maxConcurrent: 0,
        schedule: { mode: 'daily', days: [], startTime: '23:00' },
        retries: 2,
        speedLimit: -1,
        postActions: { openPath: '', power: 'hibernate' },
        defaultSaveDir: '/downloads/night',
      })
    ).toEqual({
      ...DEFAULT_QUEUE_CONFIG,
      name: 'Night',
      retries: 2,
      defaultSaveDir: '/downloads/night',
    })
  })
})

describe('queueScheduleSchema', () => {
  it('accepts none, once, and daily schedules', () => {
    for (const schedule of [
      { mode: 'none' },
      { mode: 'once', date: '2026-10-03', startTime: '09:00', stopTime: null },
      {
        mode: 'daily',
        days: [0, 6],
        startTime: '23:30',
        stopTime: '07:00',
      },
    ]) {
      expect(queueScheduleSchema.parse(schedule)).toEqual(schedule)
    }
  })

  it('rejects malformed times, weekdays, and extra keys', () => {
    for (const schedule of [
      { mode: 'once', date: '3 Oct', startTime: '09:00', stopTime: null },
      { mode: 'once', date: '2026-10-03', startTime: '24:00', stopTime: null },
      { mode: 'daily', days: [7], startTime: '09:00', stopTime: null },
      { mode: 'daily', days: [1, 1], startTime: '09:00', stopTime: null },
      { mode: 'daily', days: [], startTime: '09:00', stopTime: null },
      { mode: 'none', startTime: '09:00' },
      { mode: 'weekly' },
    ]) {
      expect(queueScheduleSchema.safeParse(schedule).success).toBe(false)
    }
  })
})

describe('queue request schemas', () => {
  it('requires a name to create a queue and rejects invalid fields instead of defaulting them', () => {
    expect(createQueueRequestSchema.parse({ name: ' Night ' })).toEqual({
      name: 'Night',
    })
    expect(
      createQueueRequestSchema.parse({
        name: 'Night',
        icon: 'night',
        maxConcurrent: 2,
        postActions: { openPath: null, power: 'sleep' },
      })
    ).toMatchObject({ icon: 'night', maxConcurrent: 2 })
    for (const invalid of [
      {},
      { name: '' },
      { name: '   ' },
      { name: null },
      { name: 'x'.repeat(65) },
      { name: 'Night', icon: 'rocket' },
      { name: 'Night', maxConcurrent: 0 },
      { name: 'Night', maxConcurrent: 33 },
      { name: 'Night', retries: 11 },
      { name: 'Night', speedLimit: -1 },
      { name: 'Night', postActions: { openPath: '', power: 'none' } },
      { name: 'Night', postActions: { power: 'none' } },
      { name: 'Night', postActions: { openPath: null, power: 'hibernate' } },
      { name: 'Night', defaultSaveDir: '' },
      { name: 'Night', unknown: true },
    ]) {
      expect(createQueueRequestSchema.safeParse(invalid).success).toBe(false)
    }
  })

  it('accepts partial strict update patches', () => {
    expect(
      updateQueueRequestSchema.parse({
        queueId: 'q1',
        patch: { maxConcurrent: 5, defaultSaveDir: null },
      })
    ).toEqual({
      queueId: 'q1',
      patch: { maxConcurrent: 5, defaultSaveDir: null },
    })
    for (const invalid of [
      { queueId: '', patch: {} },
      { queueId: 'q'.repeat(65), patch: {} },
      { queueId: 'q1', patch: { name: null } },
      { queueId: 'q1', patch: { maxConcurrent: '5' } },
      { queueId: 'q1', patch: { schedule: { mode: 'daily' } } },
      { queueId: 'q1', patch: { other: 1 } },
      { queueId: 'q1', patch: {}, extra: true },
    ]) {
      expect(updateQueueRequestSchema.safeParse(invalid).success).toBe(false)
    }
  })

  it('bounds bulk task lists and validates membership requests', () => {
    const tooMany = Array.from(
      { length: MAX_QUEUE_BULK_TASKS + 1 },
      (_, index) => `t${index}`
    )
    expect(
      assignTasksToQueueRequestSchema.parse({
        taskIds: ['a'],
        queueId: 'main',
        hold: true,
      })
    ).toEqual({ taskIds: ['a'], queueId: 'main', hold: true })
    expect(
      assignTasksToQueueRequestSchema.safeParse({
        taskIds: [],
        queueId: 'main',
      }).success
    ).toBe(false)
    expect(
      assignTasksToQueueRequestSchema.safeParse({
        taskIds: tooMany,
        queueId: 'main',
      }).success
    ).toBe(false)
    expect(
      moveQueueEntriesRequestSchema.safeParse({
        taskIds: ['a'],
        direction: 'sideways',
      }).success
    ).toBe(false)
    expect(
      removeTasksFromQueueRequestSchema.safeParse({ taskIds: [''] }).success
    ).toBe(false)
    expect(queueIdRequestSchema.safeParse({}).success).toBe(false)
    expect(pickOpenPathRequestSchema.safeParse({ kind: 'url' }).success).toBe(
      false
    )
  })

  it('allows an empty description (delete) and caps its length', () => {
    expect(
      setTaskDescriptionRequestSchema.parse({ taskId: 't', description: '' })
    ).toEqual({ taskId: 't', description: '' })
    expect(
      setTaskDescriptionRequestSchema.safeParse({
        taskId: 't',
        description: 'x'.repeat(4097),
      }).success
    ).toBe(false)
  })
})

describe('queue result schemas', () => {
  it('describes snapshots and failures', () => {
    const snapshot = {
      revision: 1,
      queues: [
        {
          id: 'main',
          builtin: true,
          order: 0,
          config: DEFAULT_QUEUE_CONFIG,
          runtime: DEFAULT_QUEUE_RUNTIME,
          nextStartAt: null,
          nextStopAt: null,
        },
      ],
      entries: [
        {
          taskId: 't',
          queueId: 'main',
          position: 1,
          state: 'manual',
          attempts: 0,
        },
      ],
      capabilities: { powerActions: [], openPath: false },
    }
    expect(queuesSnapshotSchema.parse(snapshot)).toEqual(snapshot)
    expect(
      queueCommandResultSchema.safeParse({ ok: true, snapshot }).success
    ).toBe(true)
    expect(
      queueCommandResultSchema.safeParse({
        ok: false,
        error: { code: 'builtinImmutable' },
      }).success
    ).toBe(true)
    expect(
      queueCommandResultSchema.safeParse({
        ok: false,
        error: { code: 'boom' },
      }).success
    ).toBe(false)
    expect(setTaskDescriptionResultSchema.safeParse({ ok: true }).success).toBe(
      true
    )
    expect(
      queueHostCapabilitiesSchema.safeParse({
        powerActions: ['none'],
        openPath: false,
      }).success
    ).toBe(false)
  })
})
