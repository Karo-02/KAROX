import nativeMessagingExtensions from '@shared/config/native-messaging-extensions.json'
import { describe, expect, it } from 'vitest'

describe('native messaging extension allowlist', () => {
  it('contains unique, browser-valid built-in identities', () => {
    expect(nativeMessagingExtensions.chromium).not.toHaveLength(0)
    expect(nativeMessagingExtensions.firefox).not.toHaveLength(0)

    for (const id of nativeMessagingExtensions.chromium) {
      expect(id).toMatch(/^[a-p]{32}$/)
    }
    for (const id of nativeMessagingExtensions.firefox) {
      expect(id).toMatch(/^[^\s@]+@[^\s@]+$/)
    }

    const all = [
      ...nativeMessagingExtensions.chromium,
      ...nativeMessagingExtensions.firefox,
    ]
    expect(new Set(all).size).toBe(all.length)
  })

  // Cross-repo contract: these literals must match the official Motrix
  // extension's real store identities. The Firefox ID is declared in
  // motrix-extension/packages/ext/manifest.config.ts
  // (browser_specific_settings.gecko.id) and pinned by a mirror test in that
  // repository; changing either side requires changing both.
  it('allowlists the store-signed Motrix extension identities', () => {
    expect(nativeMessagingExtensions.chromium).toContain(
      'lggbokfckofcgjndaboioakcmincinpo'
    )
    expect(nativeMessagingExtensions.chromium).toContain(
      'efcflljngohddnmfmebiamigoikmdfbf'
    )
    expect(nativeMessagingExtensions.firefox).toContain(
      'motrix-extension@motrix.app'
    )
  })

  // The KAROX extension's Gecko ID is declared in
  // packages/extension/manifest.config.ts and pinned by
  // packages/extension/src/__tests__/manifest-identity.test.ts; change both
  // together.
  //
  // TODO(karox-chromium-id): the KAROX extension has no Chromium ID yet. Its
  // manifest deliberately embeds no `key`, so the ID is assigned by the
  // Chrome Web Store / Edge Add-ons listing once those exist; add each store
  // ID here (and to this test) at that point. Until then local unpacked
  // builds are trusted through KAROX_DEV_TRUSTED_EXTENSIONS.
  it('allowlists the KAROX extension identity', () => {
    expect(nativeMessagingExtensions.firefox).toContain(
      'karox-extension@karo-02.github.io'
    )
  })
})
