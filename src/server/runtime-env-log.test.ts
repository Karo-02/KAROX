import { describe, expect, it, vi } from 'vitest'
import { logRuntimeEnvAliasUsage } from './runtime-env-log'

describe('logRuntimeEnvAliasUsage (server)', () => {
  it('stays silent for KAROX_ variables and unrelated variables', () => {
    const log = { warn: vi.fn() }

    logRuntimeEnvAliasUsage(log, {
      KAROX_DATA_DIR: '/data',
      MOTRIX_BRIDGE_TOKEN: 'external',
    })

    expect(log.warn).not.toHaveBeenCalled()
  })

  it('warns once per deprecated server alias, without values', () => {
    const log = { warn: vi.fn() }

    logRuntimeEnvAliasUsage(log, {
      MOTRIX_DATA_DIR: '/secret/data',
      MOTRIX_OPERATOR_TOKEN: 'secret-token',
      MOTRIX_MDXP_PORT: '16801',
    })

    expect(log.warn).toHaveBeenCalledTimes(3)
    expect(log.warn).toHaveBeenCalledWith(
      { variable: 'MOTRIX_DATA_DIR', replacement: 'KAROX_DATA_DIR' },
      'MOTRIX_DATA_DIR is deprecated; use KAROX_DATA_DIR instead'
    )
    const logged = JSON.stringify(log.warn.mock.calls)
    expect(logged).not.toContain('secret-token')
    expect(logged).not.toContain('/secret/data')
  })

  it('warns when a preset KAROX_ value shadows a different MOTRIX_ value', () => {
    const log = { warn: vi.fn() }

    logRuntimeEnvAliasUsage(log, {
      KAROX_DEFAULT_SAVE_DIR: '/downloads',
      MOTRIX_DEFAULT_SAVE_DIR: '/downloads/custom',
    })

    expect(log.warn).toHaveBeenCalledTimes(1)
    expect(log.warn.mock.calls[0][1]).toContain(
      'KAROX_DEFAULT_SAVE_DIR and MOTRIX_DEFAULT_SAVE_DIR are both set with different values; using KAROX_DEFAULT_SAVE_DIR'
    )
  })

  it('treats an empty KAROX_ value as unset and reports the alias', () => {
    const log = { warn: vi.fn() }

    logRuntimeEnvAliasUsage(log, {
      KAROX_PUBLIC_URL: '',
      MOTRIX_PUBLIC_URL: 'https://old.example',
    })

    expect(log.warn).toHaveBeenCalledTimes(1)
    expect(log.warn.mock.calls[0][1]).toContain('is deprecated')
  })
})
