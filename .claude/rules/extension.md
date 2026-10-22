---
description: Browser extension package (packages/extension) rules
paths: ["packages/extension/**"]
---

# Browser Extension

`packages/extension` (`@karox/extension`, private) is the KAROX browser
extension for Chromium (Chrome, Edge) and Firefox, forked from the MIT
`motrix-extension` (see `packages/extension/UPSTREAM.md` for the fork point and
the old-to-new file rename map). Safari compiles but is deferred and not
released.

## Isolation

- The extension is a separate build with its own `tsconfig*.json`,
  `vite.config.ts` and `vitest.config.ts`. Root `tsc`, `vitest` and
  `check:boundaries` stay app-only; the extension has its own scripts.
- It never imports from `src/` (the app) and the app never imports from
  `packages/extension`. The two share the wire protocol only through
  `@motrix/mdxp` and, once it lands, `@karox/bridge-protocol`. Until then
  `src/shared/karox-protocol.ts` holds a minimal local contract marked with a
  `TODO(@karox/bridge-protocol)`; switch it to the package, do not fork it.
- Inside the package, keep `src/background/` (service worker, transport,
  policy), `src/content/`, `src/popup/`, `src/options/`, `src/components/ui/`
  and `src/shared/` layering as upstream. Import browser APIs only through
  `@/shared/browser` (`extensionBrowser`, `nativeBrowser`); Biome denies the
  `browser` and `chrome` globals outside tests.

## Wire identifiers that must not be renamed

These are compatibility contracts with the MDXP/MBP1 ecosystem and are guarded
by `src/__tests__/protocol-identifiers.test.ts`:

- `'motrix-bridge'` (discovery `app` id, bound into the MBP1 transcript) and the
  `motrix-bridge.v1` subprotocol;
- the `X-Motrix-Bridge` header;
- every `MBP1/...` label and pairing-transcript constant;
- `motrix/*` method names and `$/...` notifications;
- `@motrix/mdxp` imports.

KAROX-owned wire additions live in the `karox/` namespace
(`karox/capabilities`, ...) and the discovery `product: 'karox'` hint. Discovery
accepts only documents with `product === 'karox'` (local sweep and remote).
`karox/capabilities` is requested after `motrix/initialized`; `MethodNotFound`
means "not a KAROX peer" and every KAROX-only feature stays off. A new `karox/*`
method needs a matching schema in `packages/bridge-protocol`, a capability
flag, graceful degradation, and a unit test for the failure path.

## Identity

- Product name in anything the user sees is **KAROX**. The only deliberate
  mention of Motrix is the non-localized credit "Based on Motrix Extension"
  (`ATTRIBUTION` in `src/shared/links.ts`). `src/shared/__tests__/rebrand.test.ts`
  fails on any other "Motrix" in locale values.
- Native-messaging host `app.karox.bridge`; Gecko ID
  `karox-extension@karo-02.github.io`; bridge candidate ports 16812-16816
  (`BRIDGE_CANDIDATE_PORTS` from `@karox/bridge-protocol/ports`); build
  defines `__KAROX_BUILD__`, `__KAROX_DEV_PAIR_BACKOFF_MS__`.
- Never embed a Chromium store `key` in the manifest. Store identities are
  placeholders until store accounts exist; local builds are trusted through the
  app's `KAROX_DEV_TRUSTED_EXTENSIONS`.
- Internal identifiers inherited from upstream (`MotrixServerEndpoint`,
  `motrix.*` storage keys, message names) stay as they are to keep upstream
  merges cheap. Do not mass-rename them.
- When logic from `rayburst-connect` is adapted, add attribution to
  `UPSTREAM.md`, `LICENSE` and `THIRD_PARTY_NOTICES.md` in the same change.

## Builds and packaging

- `pnpm --filter @karox/extension build:chromium|build:firefox|build:webstore`
  each type-check, build and run the matching `scripts/verify-*` verifier.
  Output goes to the ignored `packages/extension/dist/<target>/`.
- The YouTube adapter is excluded from Firefox, Safari and web-store builds;
  keep that fence (`build-variant-plugin.ts`, `build-flags.ts`).
- `@crxjs/vite-plugin` and `@wxt-dev/browser` are patched through the root
  `pnpm-workspace.yaml` `patchedDependencies` (files in root `patches/`).
  `@wxt-dev/browser` is pinned to the patched version; re-review both patches on
  any upgrade.
- Icons are rendered from `build/brand/` by
  `node packages/extension/scripts/gen-icons.mjs`; do not hand-edit PNGs.

## Settings and popup UI

Follow the existing surface before adding a control.

- Use primitives from `src/components/ui/`; do not introduce a parallel select,
  switch, field or button style.
- Settings page: group preferences in `SettingSection` and `FieldGroup`; use
  `FormField` with `Field orientation="responsive"`, `FieldContent` and
  `FieldLabel` (labels and descriptions precede the control). Selects use the
  shared `min-w-48` trigger, never `w-full`. Switches use
  `orientation="horizontal"`, multiline inputs `orientation="vertical"`. Keep
  the Apply/Cancel `SettingsTabForm` flow.
- Popup quick settings: binary preferences are `QuickSettingRow` rows with a
  switch; keep immediate per-setting persistence and concise copy.
- Scrollable popup forms bound to the viewport; headers and actions stay
  outside the scrolling body; fields are shrinkable single-column grids; reserve
  space for focus rings. Verify at the real popup size (400 x 600) and a
  narrower viewport.
- Add user-facing copy to every supported locale (`src/shared/locales/*.json`,
  plus `public/_locales/*/messages.json` for store text) with matching
  placeholders; reuse an existing key when the meaning is unchanged. Preserve
  RTL with logical spacing (`ps`/`pe`, `start`/`end`); URLs and request headers
  stay LTR.
- A previously enabled preference must stay possible to turn off when enabling
  it is no longer supported.

## Verification

```bash
pnpm run typecheck:extension
pnpm run test:extension
pnpm --filter @karox/extension build:chromium
pnpm --filter @karox/extension build:firefox
```

Also run `pnpm --filter @karox/extension build:webstore` for manifest, build
variant or store-tooling changes, and the root gate in `commit-and-quality.md`.
