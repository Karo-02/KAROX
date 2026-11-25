/**
 * Single source of truth for the KAROX brand identity.
 *
 * Pure descriptive data only (no IO, no host APIs), so every layer may import
 * it. Change the product's name, identifiers, or release source here rather
 * than at call sites.
 *
 * Compatibility contracts shared with the upstream Motrix ecosystem are NOT
 * branding and deliberately do not live here: the native-messaging host
 * `app.motrix.bridge`, MBP1/MDXP identifiers, browser-extension IDs,
 * `@motrix/*` packages, the plugin contract (`motrix-plugin.json`,
 * `engines.motrix`, `motrix:plugin-api`), the plugin registry URL, aria2 fork
 * version strings, and `ENGINE_RPC_SECRET`. They live next to the code that
 * speaks each protocol and must not be renamed. KAROX's own native-messaging
 * host name, `app.karox.bridge` (used by `@karox/extension`), is registered
 * alongside the shared one by `src/main/bridge/native-messaging-installer.ts`.
 */

const UPDATE_OWNER = 'Karo-02'
const UPDATE_REPO = 'KAROX'
const REPOSITORY_URL = `https://github.com/${UPDATE_OWNER}/${UPDATE_REPO}`
const LEGACY_PRODUCT_NAME = 'Motrix'

export const BRAND = {
  /** User-facing product and display name. */
  productName: 'KAROX',
  /** Reverse-DNS application identifier for the rebranded app. */
  appId: 'com.karox.app',
  /** Flatpak application id, the single source for Flatpak file names and runtime detection. */
  flatpakId: 'io.github.Karo_02.KAROX',
  /** Primary deep-link URL scheme, without the trailing colon. */
  scheme: 'karox',
  /** Retired deep-link schemes, accepted on ingress only for compatibility; never registered or emitted. */
  legacySchemes: ['motrix', 'mo'],
  /** Prefix of the runtime environment variables owned by the app. */
  envPrefix: 'KAROX_',
  /** Deprecated environment-variable prefix; `resolveEnvAlias` reads it only when the `envPrefix` name is unset. */
  legacyEnvPrefix: 'MOTRIX_',
  /** Name of the upstream product this app derives from, for migration and attribution. */
  legacyProductName: LEGACY_PRODUCT_NAME,
  /** Non-localized product credit naming the upstream project. */
  attribution: `Based on ${LEGACY_PRODUCT_NAME}`,
  /** Copyright holder of the KAROX product. */
  copyrightHolder: 'Karo',
  /** Public profile of the copyright holder. */
  copyrightHolderUrl: 'https://github.com/Karo-02',
  /** Suffix of new partial downloads (`INCOMPLETE_SUFFIX`). */
  partialSuffix: '.karox',
  /** Partial-download suffix written by Motrix; still recognized when resuming, finalizing, and cleaning up. */
  legacyPartialSuffix: '.motrix',
  /**
   * Update and release source, the single place to swap it. The desktop
   * updater applies it at startup (`UpdateManager` feed); the electron-builder
   * `publish` entries mirror it and brand-parity.test.ts keeps them aligned.
   */
  updates: {
    provider: 'github',
    owner: UPDATE_OWNER,
    repo: UPDATE_REPO,
  },
  /** Public project URLs derived from `updates`. */
  urls: {
    /** Source repository home page. */
    repository: REPOSITORY_URL,
    /** Release listing. */
    releases: `${REPOSITORY_URL}/releases`,
    /** Issue tracker. */
    issues: `${REPOSITORY_URL}/issues`,
    /** Public documentation directory on the default branch. */
    docs: `${REPOSITORY_URL}/tree/main/docs`,
  },
} as const

export type Brand = typeof BRAND
