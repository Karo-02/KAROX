import { describe, expect, it } from 'vitest'
import { RUNTIME_ENV_SUFFIXES, RuntimeEnv, runtimeEnvName } from './runtime-env'

describe('runtime env registry', () => {
  it('registers bare, unique, upper-case suffixes', () => {
    expect(new Set(RUNTIME_ENV_SUFFIXES).size).toBe(RUNTIME_ENV_SUFFIXES.length)
    for (const [key, suffix] of Object.entries(RuntimeEnv)) {
      expect(suffix).toBe(key)
      expect(suffix).toMatch(/^[A-Z0-9][A-Z0-9_]*$/)
      expect(suffix).not.toMatch(/^(KAROX|MOTRIX)_/)
    }
  })

  it('names the preferred KAROX variable', () => {
    expect(runtimeEnvName(RuntimeEnv.USER_DATA)).toBe('KAROX_USER_DATA')
  })
})
