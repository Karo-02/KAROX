import { describe, expect, it } from 'vitest'
import {
  EXTERNAL_URLS,
  getDownloadPerformanceUrl,
  getFfmpegManualUrl,
  getLinuxAutostartUrl,
  getNatTroubleshootingUrl,
} from './external-urls'

const KAROX_REPOSITORY = 'https://github.com/Karo-02/KAROX'
const KAROX_DOCS = `${KAROX_REPOSITORY}/tree/main/docs`

describe('product links', () => {
  it('point at the KAROX repository', () => {
    expect(EXTERNAL_URLS.github.repository).toBe(KAROX_REPOSITORY)
    expect(EXTERNAL_URLS.github.releases).toBe(`${KAROX_REPOSITORY}/releases`)
    expect(EXTERNAL_URLS.github.issues).toBe(`${KAROX_REPOSITORY}/issues`)
    expect(EXTERNAL_URLS.motrix.home).toBe(KAROX_REPOSITORY)
    expect(EXTERNAL_URLS.motrix.changelog).toBe(`${KAROX_REPOSITORY}/releases`)
    expect(EXTERNAL_URLS.motrix.releaseNotes).toBe(
      `${KAROX_REPOSITORY}/tree/main/docs/release-notes`
    )
    expect(EXTERNAL_URLS.motrix.acknowledgments).toBe(
      `${KAROX_REPOSITORY}/blob/main/THIRD_PARTY_NOTICES.md`
    )
  })

  it('credit the package.json author shown in the About dialog', () => {
    expect(EXTERNAL_URLS.github.author).toBe('https://github.com/Karo-02')
  })

  it('open the KAROX docs for every manual topic', () => {
    const { manual } = EXTERNAL_URLS.motrix
    expect(manual.home).toBe(KAROX_DOCS)
    expect(manual.advancedProxy).toBe(KAROX_DOCS)
    expect(manual.defaultApplication).toBe(KAROX_DOCS)
    for (const topic of [
      manual.ffmpeg,
      manual.linuxAutostart,
      manual.downloadPerformance,
      manual.natTroubleshooting,
    ]) {
      expect(topic).toEqual({ en: KAROX_DOCS, zh: KAROX_DOCS })
    }
  })
})

describe('third-party and compatibility links', () => {
  it('keep their upstream locations', () => {
    expect(EXTERNAL_URLS.motrix.plugins).toBe('https://motrix.app/plugins')
    expect(EXTERNAL_URLS.browserExtension.chrome).toBe(
      'https://chromewebstore.google.com/detail/motrix-extension/lggbokfckofcgjndaboioakcmincinpo'
    )
    expect(EXTERNAL_URLS.browserExtension.firefox).toBe(
      'https://addons.mozilla.org/en-US/firefox/addon/motrix-extension/'
    )
  })

  it('points FFmpeg downloads at the standalone motrixapp project', () => {
    expect(EXTERNAL_URLS.github.ffmpegStaticReleases).toBe(
      'https://github.com/motrixapp/ffmpeg-static/releases/latest'
    )
  })
})

describe('localized manual helpers', () => {
  it.each([
    ['ffmpeg', getFfmpegManualUrl, 'ffmpeg'],
    ['NAT troubleshooting', getNatTroubleshootingUrl, 'natTroubleshooting'],
    ['download performance', getDownloadPerformanceUrl, 'downloadPerformance'],
    ['Linux autostart', getLinuxAutostartUrl, 'linuxAutostart'],
  ] as const)('selects the %s manual by locale', (_name, resolve, key) => {
    const urls = EXTERNAL_URLS.motrix.manual[key]
    for (const locale of ['zh-CN', 'zh-TW', 'zh-Hant-TW', 'ZH-cn']) {
      expect(resolve(locale)).toBe(urls.zh)
    }
    for (const locale of ['en-US', 'de', 'ja', '']) {
      expect(resolve(locale)).toBe(urls.en)
    }
  })
})
