import { describe, expect, it } from 'vitest'
import { taskInspectorActivityEnvironment } from './task-inspector-activity-environment'

describe('taskInspectorActivityEnvironment', () => {
  it('exposes deterministic clocks and the query seam only in test mode', () => {
    const options = taskInspectorActivityEnvironment({
      NODE_ENV: 'test',
      MOTRIX_E2E_ACTIVITY_WALL_NOW: '1700000000000',
      MOTRIX_E2E_ACTIVITY_MONOTONIC_NOW: '100000',
      MOTRIX_E2E_ACTIVITY_FAIL_AFTER_FIRST_QUERY: '1',
    })

    expect(options.runtime.wallNow?.()).toBe(1_700_000_000_000)
    expect(options.runtime.monotonicNow?.()).toBe(100_000)
    expect(options.query.failAfterFirstQuery).toBe(true)
  })

  it('ignores all E2E controls outside test mode', () => {
    const options = taskInspectorActivityEnvironment({
      NODE_ENV: 'production',
      MOTRIX_E2E_ACTIVITY_WALL_NOW: '1700000000000',
      MOTRIX_E2E_ACTIVITY_MONOTONIC_NOW: '100000',
      MOTRIX_E2E_ACTIVITY_FAIL_AFTER_FIRST_QUERY: '1',
    })

    expect(options).toEqual({ runtime: {}, query: {} })
  })

  it('reads the KAROX_ names and prefers them over the deprecated aliases', () => {
    const options = taskInspectorActivityEnvironment({
      NODE_ENV: 'test',
      KAROX_E2E_ACTIVITY_WALL_NOW: '1700000000000',
      MOTRIX_E2E_ACTIVITY_WALL_NOW: '1600000000000',
      KAROX_E2E_ACTIVITY_MONOTONIC_NOW: '0',
      KAROX_E2E_ACTIVITY_FAIL_AFTER_FIRST_QUERY: '1',
    })

    expect(options.runtime.wallNow?.()).toBe(1_700_000_000_000)
    expect(options.runtime.monotonicNow?.()).toBe(0)
    expect(options.query.failAfterFirstQuery).toBe(true)
  })

  it('treats empty values as unset', () => {
    const options = taskInspectorActivityEnvironment({
      NODE_ENV: 'test',
      KAROX_E2E_ACTIVITY_WALL_NOW: '',
      KAROX_E2E_ACTIVITY_MONOTONIC_NOW: '',
      KAROX_E2E_ACTIVITY_FAIL_AFTER_FIRST_QUERY: '',
    })

    expect(options).toEqual({ runtime: {}, query: {} })
  })
})
