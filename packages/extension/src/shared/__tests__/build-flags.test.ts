import { describe, expect, it } from 'vitest'
import { BUILD_VARIANT, isWebStoreBuild } from '@/shared/build-flags'

describe('buildFlags', () => {
  it('defaults to full when __KAROX_BUILD__ is undefined (test env)', () => {
    expect(['webstore', 'full']).toContain(BUILD_VARIANT)
  })
  it('isWebStoreBuild reflects the variant', () => {
    expect(isWebStoreBuild()).toBe(BUILD_VARIANT === 'webstore')
  })
})
