/** Centralised outbound links used across extension surfaces. */
export const LINKS = {
  website: 'https://github.com/Karo-02/KAROX',
  repo: 'https://github.com/Karo-02/KAROX',
  appReleases: 'https://github.com/Karo-02/KAROX/releases',
  issues: 'https://github.com/Karo-02/KAROX/issues',
  docs: 'https://github.com/Karo-02/KAROX/tree/main/docs',
  license: 'https://github.com/Karo-02/KAROX/blob/main/LICENSE',
} as const

/**
 * Non-localized credit for the upstream project this extension is forked
 * from (MIT). Deliberately the only user-visible mention of "Motrix".
 */
export const ATTRIBUTION = {
  text: 'Based on Motrix Extension',
  url: 'https://github.com/motrixapp/motrix-extension',
} as const
