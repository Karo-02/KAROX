import { describe, expect, it } from 'vitest'
import { BRAND } from './brand'

describe('BRAND', () => {
  it('describes the KAROX product identity', () => {
    expect(BRAND.productName).toBe('KAROX')
    expect(BRAND.appId).toBe('com.karox.app')
    expect(BRAND.flatpakId).toBe('io.github.Karo_02.KAROX')
    expect(BRAND.scheme).toBe('karox')
    expect(BRAND.legacyProductName).toBe('Motrix')
    expect(BRAND.attribution).toBe('Based on Motrix')
    expect(BRAND.copyrightHolder).toBe('Karo')
    expect(BRAND.copyrightHolderUrl).toBe('https://github.com/Karo-02')
  })

  it('keeps the primary scheme out of the retired ingress-only schemes', () => {
    expect(BRAND.legacySchemes).toEqual(['motrix', 'mo'])
    expect(BRAND.legacySchemes).not.toContain(BRAND.scheme)
    for (const scheme of [BRAND.scheme, ...BRAND.legacySchemes]) {
      expect(scheme).toMatch(/^[a-z][a-z0-9+.-]*$/)
    }
  })

  it('describes the partial-download suffixes without adopting them', () => {
    expect(BRAND.partialSuffix).toBe('.karox')
    expect(BRAND.legacyPartialSuffix).toBe('.motrix')
  })

  it('uses distinct environment-variable prefixes', () => {
    expect(BRAND.envPrefix).toBe('KAROX_')
    expect(BRAND.legacyEnvPrefix).toBe('MOTRIX_')
  })

  it('derives every project URL from the update source', () => {
    expect(BRAND.updates).toEqual({
      provider: 'github',
      owner: 'Karo-02',
      repo: 'KAROX',
    })
    const repository = `https://github.com/${BRAND.updates.owner}/${BRAND.updates.repo}`
    expect(BRAND.urls).toEqual({
      repository,
      releases: `${repository}/releases`,
      issues: `${repository}/issues`,
      docs: `${repository}/tree/main/docs`,
    })
  })
})
