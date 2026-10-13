import { describe, expect, it } from 'vitest'
import { inspectEnvAliases } from './env-alias-diagnostics'

describe('inspectEnvAliases', () => {
  it('reports nothing when no alias is involved', () => {
    expect(
      inspectEnvAliases({ KAROX_USER_DATA: '/a', OTHER: 'x' }, [
        'USER_DATA',
        'RPC_PORT',
      ])
    ).toEqual({ deprecated: [], shadowed: [] })
  })

  it('reports a deprecated alias that supplies the value', () => {
    expect(
      inspectEnvAliases({ MOTRIX_USER_DATA: '/old' }, ['USER_DATA'])
    ).toEqual({
      deprecated: [
        {
          suffix: 'USER_DATA',
          name: 'KAROX_USER_DATA',
          legacyName: 'MOTRIX_USER_DATA',
        },
      ],
      shadowed: [],
    })
  })

  it('does not report a deprecated alias that is not read', () => {
    expect(
      inspectEnvAliases(
        { KAROX_USER_DATA: '/same', MOTRIX_USER_DATA: '/same' },
        ['USER_DATA']
      )
    ).toEqual({ deprecated: [], shadowed: [] })
  })

  it('reports a shadowed alias when both names hold different values', () => {
    expect(
      inspectEnvAliases({ KAROX_RPC_PORT: '1', MOTRIX_RPC_PORT: '2' }, [
        'RPC_PORT',
      ])
    ).toEqual({
      deprecated: [],
      shadowed: [
        {
          suffix: 'RPC_PORT',
          name: 'KAROX_RPC_PORT',
          legacyName: 'MOTRIX_RPC_PORT',
        },
      ],
    })
  })

  it('treats empty strings as unset', () => {
    expect(
      inspectEnvAliases({ KAROX_RPC_PORT: '1', MOTRIX_RPC_PORT: '' }, [
        'RPC_PORT',
      ])
    ).toEqual({ deprecated: [], shadowed: [] })
    expect(
      inspectEnvAliases({ KAROX_RPC_PORT: '', MOTRIX_RPC_PORT: '2' }, [
        'RPC_PORT',
      ]).deprecated
    ).toHaveLength(1)
  })

  it('never includes variable values in the report', () => {
    const report = inspectEnvAliases(
      { KAROX_SECRETS_SEED: 'secret-a', MOTRIX_SECRETS_SEED: 'secret-b' },
      ['SECRETS_SEED']
    )
    expect(JSON.stringify(report)).not.toContain('secret-')
  })
})
