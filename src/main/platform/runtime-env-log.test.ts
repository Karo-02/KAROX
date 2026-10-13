import { describe, expect, it, vi } from 'vitest'
import { logRuntimeEnvAliasUsage } from './runtime-env-log'

describe('logRuntimeEnvAliasUsage', () => {
  it('stays silent for KAROX_ variables and unrelated variables', () => {
    const log = { warn: vi.fn() }

    logRuntimeEnvAliasUsage(log, { KAROX_USER_DATA: '/a', MOTRIX_CLI: 'x' })

    expect(log.warn).not.toHaveBeenCalled()
  })

  it('warns once per deprecated alias in use, naming the replacement', () => {
    const log = { warn: vi.fn() }

    logRuntimeEnvAliasUsage(log, {
      MOTRIX_USER_DATA: '/secret/path',
      MOTRIX_RPC_PORT: '16801',
    })

    expect(log.warn).toHaveBeenCalledTimes(2)
    expect(log.warn).toHaveBeenCalledWith(
      { variable: 'MOTRIX_USER_DATA', replacement: 'KAROX_USER_DATA' },
      'MOTRIX_USER_DATA is deprecated; use KAROX_USER_DATA instead'
    )
    expect(JSON.stringify(log.warn.mock.calls)).not.toContain('/secret/path')
  })

  it('warns when both forms are set with different values', () => {
    const log = { warn: vi.fn() }

    logRuntimeEnvAliasUsage(log, {
      KAROX_USER_DATA: '/new',
      MOTRIX_USER_DATA: '/old',
    })

    expect(log.warn).toHaveBeenCalledTimes(1)
    expect(log.warn.mock.calls[0][1]).toContain(
      'KAROX_USER_DATA and MOTRIX_USER_DATA are both set with different values'
    )
  })

  it('does not warn when both forms agree', () => {
    const log = { warn: vi.fn() }

    logRuntimeEnvAliasUsage(log, {
      KAROX_USER_DATA: '/same',
      MOTRIX_USER_DATA: '/same',
    })

    expect(log.warn).not.toHaveBeenCalled()
  })
})
