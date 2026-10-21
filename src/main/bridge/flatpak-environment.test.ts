import { describe, expect, it } from 'vitest'
import { isPackagedLinuxFlatpak, KAROX_FLATPAK_ID } from './flatpak-environment'

describe('isPackagedLinuxFlatpak', () => {
  it('recognizes the packaged KAROX Flatpak', () => {
    expect(KAROX_FLATPAK_ID).toBe('io.github.Karo_02.KAROX')
    expect(
      isPackagedLinuxFlatpak({
        platform: 'linux',
        isPackaged: true,
        env: { FLATPAK_ID: KAROX_FLATPAK_ID },
      })
    ).toBe(true)
  })

  it.each([
    {
      platform: 'linux' as const,
      isPackaged: false,
      env: { FLATPAK_ID: KAROX_FLATPAK_ID },
    },
    {
      platform: 'darwin' as const,
      isPackaged: true,
      env: { FLATPAK_ID: KAROX_FLATPAK_ID },
    },
    {
      platform: 'linux' as const,
      isPackaged: true,
      env: { FLATPAK_ID: 'org.example.Other' },
    },
    {
      platform: 'linux' as const,
      isPackaged: true,
      env: { FLATPAK_ID: 'app.motrix.native' },
    },
    {
      platform: 'linux' as const,
      isPackaged: true,
      env: {},
    },
  ])('rejects a non-KAROX Flatpak environment: %o', (options) => {
    expect(isPackagedLinuxFlatpak(options)).toBe(false)
  })
})
