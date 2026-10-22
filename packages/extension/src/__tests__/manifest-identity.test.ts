import { describe, expect, it } from 'vitest'
import manifestConfig from '#manifest-config'

// Contract with the desktop app: it allowlists this exact ID in
// src/shared/config/native-messaging-extensions.json (pinned by
// src/main/bridge/native-messaging-extensions.test.ts). Native messaging on Firefox only works while both sides agree,
// so changing the ID here requires changing the desktop allowlist in the same
// release — and vice versa.
const STORE_SIGNED_GECKO_ID = 'karox-extension@karo-02.github.io'

describe('manifest identity', () => {
  it('declares the store-signed Gecko ID for Firefox builds', async () => {
    const manifest = (await manifestConfig({
      command: 'build',
      mode: 'firefox',
    })) as Record<string, unknown>
    const settings = manifest.browser_specific_settings as
      | {
          gecko?: {
            id?: string
            data_collection_permissions?: { required?: string[] }
          }
        }
      | undefined
    expect(settings?.gecko?.id).toBe(STORE_SIGNED_GECKO_ID)
    expect(settings?.gecko?.data_collection_permissions?.required).toEqual([
      'authenticationInfo',
      'browsingActivity',
      'websiteContent',
      'websiteActivity',
    ])
  })
})
