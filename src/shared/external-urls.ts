import { BRAND } from './brand'

/**
 * Central registry for external URLs used across main and renderer —
 * help menu links, docs deep-links, issue tracker. Keep all hardcoded
 * public URLs here so migrations (domain change, docs restructure,
 * locale-specific redirects) only touch one file.
 *
 * Product links (website, manual, releases, issues) derive from `BRAND`.
 * Third-party and upstream-compatibility links (browser-extension store
 * listings, the ffmpeg-static project, the plugin directory that pairs with
 * the plugin registry) intentionally stay on their upstream locations.
 */

// No per-topic KAROX manual pages exist yet, so every manual link opens the
// public docs directory. Point a topic at its file under `docs/` once written.
const PRODUCT_DOCS = BRAND.urls.docs

export const EXTERNAL_URLS = {
  // Third-party/compat: the upstream Motrix browser extension stays the
  // supported extension; its store listings are not product branding.
  browserExtension: {
    chrome:
      'https://chromewebstore.google.com/detail/motrix-extension/lggbokfckofcgjndaboioakcmincinpo',
    edge: 'https://microsoftedge.microsoft.com/addons/detail/motrix-extension/efcflljngohddnmfmebiamigoikmdfbf',
    firefox: 'https://addons.mozilla.org/en-US/firefox/addon/motrix-extension/',
    // Safari packages use their own release tags; latest points to Chromium/Firefox.
    safari:
      'https://github.com/motrixapp/motrix-extension/releases?q=safari&expanded=true',
    development:
      'https://github.com/motrixapp/motrix-extension#manual-browser-workflow-development',
  },
  github: {
    repository: BRAND.urls.repository,
    releases: BRAND.urls.releases,
    issues: BRAND.urls.issues,
    // Pairs with the package.json author shown beside it in the About dialog;
    // both change together, not in this module alone. Upstream credit lives
    // in LICENSE and `BRAND.attribution`.
    author: BRAND.copyrightHolderUrl,
    // Third-party/compat: managed FFmpeg downloads come from this project.
    ffmpegStaticReleases:
      'https://github.com/motrixapp/ffmpeg-static/releases/latest',
  },
  // TODO(rebrand): rename this group once its call sites migrate; it now
  // holds product links, not motrix.app links (except `plugins`).
  motrix: {
    home: BRAND.urls.repository,
    acknowledgments: `${BRAND.urls.repository}/blob/main/THIRD_PARTY_NOTICES.md`,
    // Third-party/compat: the plugin directory pairs with the upstream plugin
    // registry (`REGISTRY_URL`); per-plugin pages are built beneath it.
    plugins: 'https://motrix.app/plugins',
    changelog: BRAND.urls.releases,
    releaseNotes: `${BRAND.urls.repository}/tree/main/docs/release-notes`,
    manual: {
      home: PRODUCT_DOCS,
      ffmpeg: { en: PRODUCT_DOCS, zh: PRODUCT_DOCS },
      linuxAutostart: { en: PRODUCT_DOCS, zh: PRODUCT_DOCS },
      downloadPerformance: { en: PRODUCT_DOCS, zh: PRODUCT_DOCS },
      natTroubleshooting: { en: PRODUCT_DOCS, zh: PRODUCT_DOCS },
      advancedProxy: PRODUCT_DOCS,
      defaultApplication: PRODUCT_DOCS,
    },
  },
} as const

export function getFfmpegManualUrl(language: string): string {
  const locale = language.toLowerCase().startsWith('zh') ? 'zh' : 'en'
  return EXTERNAL_URLS.motrix.manual.ffmpeg[locale]
}

export function getNatTroubleshootingUrl(language: string): string {
  const locale = language.toLowerCase().startsWith('zh') ? 'zh' : 'en'
  return EXTERNAL_URLS.motrix.manual.natTroubleshooting[locale]
}

export function getDownloadPerformanceUrl(language: string): string {
  const locale = language.toLowerCase().startsWith('zh') ? 'zh' : 'en'
  return EXTERNAL_URLS.motrix.manual.downloadPerformance[locale]
}

export function getLinuxAutostartUrl(language: string): string {
  const locale = language.toLowerCase().startsWith('zh') ? 'zh' : 'en'
  return EXTERNAL_URLS.motrix.manual.linuxAutostart[locale]
}
