# KAROX Trademark & Brand Usage Policy

This policy governs the use of the **KAROX** name, wordmarks, logos, icons, and product identifiers owned by **Karo** ([github.com/Karo-02](https://github.com/Karo-02)).

While the KAROX source code is openly licensed under permissive open-source terms ([`LICENSE`](LICENSE) / [`LICENSE-APACHE`](LICENSE-APACHE)), permissive code licenses do **not** transfer ownership of trademarks, product identity, or official distribution channels. Protecting the KAROX brand protects users from supply-chain spoofing, counterfeit installers, and maliciously modified binaries.

---

## Covered Brand Assets

- The wordmark **KAROX** (in any capitalization or script, including «کاروکس»)
- Application icons and logo marks (`public/app-icon.png`, `public/mo-logo.svg`, `public/apple-touch-icon.png`, `build/icon.*`, `build/256x256.png`, `src-tauri/icons/*`, `packages/extension/public/icons/*`)
- Official identifiers and endpoints when used to impersonate official builds (`com.karox.app`, `io.github.Karo_02.KAROX`, `ghcr.io/karo-02/karox-server`, `https://github.com/Karo-02/KAROX`)

---

## Permitted Uses (No Prior Written Permission Needed)

You may use the KAROX name and wordmark for **nominative and attribution purposes**, provided it does not imply sponsorship or endorsement by Karo:

1. **Attribution & Fork Notices**: Accurately stating *"Based on KAROX"* or *"Forked from KAROX by Karo"*, linking back to `https://github.com/Karo-02/KAROX`.
2. **Unmodified Redistribution**: Redistributing exact, bit-for-bit official release installers downloaded from [GitHub Releases](https://github.com/Karo-02/KAROX/releases) with checksums intact.
3. **Community & Editorial Reference**: Referencing KAROX in articles, tutorials, package managers (where explicitly packaged from official upstream tags), reviews, and compatibility notes.

---

## Restricted Uses (Permission Required / Prohibited for Modified Builds)

Unless you receive explicit written permission from **Karo**:

1. **Modified Builds & Forks**: If you compile modified source code or build an unofficial fork, you **must**:
   - Rename the application (do not call the binary or app **KAROX**);
   - Replace application icons (`build/icon.*`, `public/app-icon.png`, etc.) with your own branding;
   - Change desktop/mobile bundle identifiers (`appId`, `flatpakId`, Android `applicationId`, iOS Bundle Identifier) and deep-link schemes (`karox://`).
2. **Misleading Channels & Impersonation**: You may not publish apps to app stores (Google Play, Apple App Store, Microsoft Store, Chrome Web Store, Firefox Add-ons, Snapcraft, Flathub) or distribute installers under the name "KAROX" or "Official KAROX" in any way that suggests official affiliation or maintenance by Karo.
3. **Commercial Endorsement**: You may not use KAROX marks or logos as part of another product's logo or claim official certification/partnership.

---

## Reporting Trademark Misuse or Fake Builds

If you discover counterfeit installers, malicious browser extensions, or unauthorized packages impersonating KAROX, please report them immediately via [GitHub Security Advisories](https://github.com/Karo-02/KAROX/security/advisories/new) or open an issue on [KAROX Issues](https://github.com/Karo-02/KAROX/issues).
