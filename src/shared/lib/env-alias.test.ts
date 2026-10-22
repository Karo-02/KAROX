import { describe, expect, it } from 'vitest'
import { resolveEnvAlias } from './env-alias'

describe('resolveEnvAlias', () => {
  it('reads the KAROX name', () => {
    expect(resolveEnvAlias({ KAROX_DATA_DIR: '/data' }, 'DATA_DIR')).toEqual({
      value: '/data',
      name: 'KAROX_DATA_DIR',
      deprecated: false,
    })
  })

  it('falls back to the deprecated MOTRIX alias', () => {
    expect(resolveEnvAlias({ MOTRIX_DATA_DIR: '/old' }, 'DATA_DIR')).toEqual({
      value: '/old',
      name: 'MOTRIX_DATA_DIR',
      deprecated: true,
    })
  })

  it('prefers the KAROX name when both are set', () => {
    expect(
      resolveEnvAlias(
        { KAROX_DATA_DIR: '/new', MOTRIX_DATA_DIR: '/old' },
        'DATA_DIR'
      )
    ).toEqual({ value: '/new', name: 'KAROX_DATA_DIR', deprecated: false })
  })

  it('reports unset when neither name is present', () => {
    expect(resolveEnvAlias({ OTHER: 'x' }, 'DATA_DIR')).toEqual({
      value: undefined,
      name: undefined,
      deprecated: false,
    })
    expect(resolveEnvAlias({}, 'DATA_DIR')).toEqual({
      value: undefined,
      name: undefined,
      deprecated: false,
    })
  })

  it('treats explicit undefined like an absent variable', () => {
    expect(
      resolveEnvAlias(
        { KAROX_DATA_DIR: undefined, MOTRIX_DATA_DIR: '/old' },
        'DATA_DIR'
      )
    ).toEqual({ value: '/old', name: 'MOTRIX_DATA_DIR', deprecated: true })
  })

  describe('empty values', () => {
    it('does not let an empty KAROX value shadow the alias', () => {
      expect(
        resolveEnvAlias(
          { KAROX_DATA_DIR: '', MOTRIX_DATA_DIR: '/old' },
          'DATA_DIR'
        )
      ).toEqual({ value: '/old', name: 'MOTRIX_DATA_DIR', deprecated: true })
    })

    it('reports unset when the only value is empty', () => {
      for (const env of [
        { KAROX_DATA_DIR: '' },
        { MOTRIX_DATA_DIR: '' },
        { KAROX_DATA_DIR: '', MOTRIX_DATA_DIR: '' },
      ]) {
        expect(resolveEnvAlias(env, 'DATA_DIR')).toEqual({
          value: undefined,
          name: undefined,
          deprecated: false,
        })
      }
    })

    it('keeps whitespace verbatim for callers that trim', () => {
      expect(
        resolveEnvAlias(
          { KAROX_MDXP_PORT: '  ', MOTRIX_MDXP_PORT: '16801' },
          'MDXP_PORT'
        )
      ).toEqual({ value: '  ', name: 'KAROX_MDXP_PORT', deprecated: false })
      expect(
        resolveEnvAlias({ MOTRIX_PUBLIC_URL: ' https://x/ ' }, 'PUBLIC_URL')
          .value
      ).toBe(' https://x/ ')
    })
  })

  it('matches variable names exactly, without case folding', () => {
    expect(
      resolveEnvAlias(
        { karox_data_dir: '/lower', Karox_DATA_DIR: '/mixed' },
        'DATA_DIR'
      ).value
    ).toBeUndefined()
  })

  it('does not read other variables that share the prefix', () => {
    expect(
      resolveEnvAlias(
        { KAROX_DATA_DIR_EXTRA: '/x', MOTRIX_DATA: '/y' },
        'DATA_DIR'
      ).value
    ).toBeUndefined()
  })

  it('accepts digits and inner underscores in the suffix', () => {
    expect(
      resolveEnvAlias({ MOTRIX_ARIA2_BIN: '/bin/aria2c' }, 'ARIA2_BIN')
    ).toEqual({
      value: '/bin/aria2c',
      name: 'MOTRIX_ARIA2_BIN',
      deprecated: true,
    })
  })

  it.each([
    '',
    'data_dir',
    '_DATA_DIR',
    'DATA-DIR',
    'DATA DIR',
    'KAROX_DATA_DIR',
    'MOTRIX_DATA_DIR',
  ])('rejects the invalid suffix %j', (suffix) => {
    expect(() => resolveEnvAlias({}, suffix)).toThrow(TypeError)
  })

  it('does not mutate the environment', () => {
    const env = Object.freeze({ MOTRIX_DATA_DIR: '/old' })
    expect(() => resolveEnvAlias(env, 'DATA_DIR')).not.toThrow()
    expect(env).toEqual({ MOTRIX_DATA_DIR: '/old' })
  })
})
