import { describe, expect, it } from 'vitest'
import { DEFAULT_APP_SETTINGS } from './app-settings'
import {
  downloadsSettingsPatchSchema,
  downloadsSettingsSchema,
} from './downloads-settings'

describe('downloads settings capture fields', () => {
  it('exposes clipboard monitoring in the Downloads dialog subset', () => {
    expect(Object.keys(downloadsSettingsSchema.shape.app.shape).sort()).toEqual(
      [
        'autofillClipboardLinks',
        'clipboardFileTypes',
        'clipboardMonitoring',
        'defaultSaveDir',
        'downloadStagingMode',
        'fileDeletionMode',
        'tempDownloadDir',
      ]
    )
    expect(
      downloadsSettingsPatchSchema.safeParse({
        app: {
          clipboardMonitoring: false,
          clipboardFileTypes: ['zip'],
        },
      }).success
    ).toBe(true)
    expect(
      downloadsSettingsPatchSchema.safeParse({
        app: { clipboardFileTypes: ['.ZIP'] },
      }).success
    ).toBe(false)
    expect(
      downloadsSettingsPatchSchema.safeParse({
        app: { confirmBrowserDownloads: true },
      }).success
    ).toBe(false)
    expect(DEFAULT_APP_SETTINGS.clipboardMonitoring).toBe(true)
  })
})
