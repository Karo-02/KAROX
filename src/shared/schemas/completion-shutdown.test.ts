import { describe, expect, it } from 'vitest'
import {
  completionShutdownRequestSchema,
  completionShutdownStateSchema,
} from './completion-shutdown'

describe('completion shutdown schemas', () => {
  it('defaults the request action to shutdown and rejects unknown actions', () => {
    expect(completionShutdownRequestSchema.parse({ enabled: true })).toEqual({
      enabled: true,
      action: 'shutdown',
    })
    expect(
      completionShutdownRequestSchema.parse({ enabled: true, action: 'sleep' })
    ).toEqual({ enabled: true, action: 'sleep' })
    expect(
      completionShutdownRequestSchema.safeParse({
        enabled: true,
        action: 'hibernate',
      }).success
    ).toBe(false)
    expect(
      completionShutdownRequestSchema.safeParse({ enabled: true, extra: 1 })
        .success
    ).toBe(false)
  })

  it('keeps legacy states valid by defaulting the queue-aware fields', () => {
    expect(
      completionShutdownStateSchema.parse({
        supported: true,
        phase: 'off',
        deadline: null,
        error: null,
      })
    ).toEqual({
      supported: true,
      phase: 'off',
      deadline: null,
      error: null,
      action: 'shutdown',
      origin: 'manual',
      queueId: null,
      supportedActions: [],
    })
    const queueState = {
      supported: true,
      phase: 'countdown',
      deadline: 60_000,
      error: null,
      action: 'quit',
      origin: 'queue',
      queueId: 'night',
      supportedActions: ['quit', 'sleep', 'shutdown'],
    }
    expect(completionShutdownStateSchema.parse(queueState)).toEqual(queueState)
    expect(
      completionShutdownStateSchema.safeParse({
        ...queueState,
        supportedActions: ['hibernate'],
      }).success
    ).toBe(false)
    expect(
      completionShutdownStateSchema.safeParse({
        ...queueState,
        origin: 'schedule',
      }).success
    ).toBe(false)
  })
})
