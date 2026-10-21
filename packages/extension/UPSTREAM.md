# Upstream

This package is a fork of the MIT-licensed browser extension of the Motrix
download manager.

- Upstream repository: <https://github.com/motrixapp/motrix-extension>
- Fork point: commit `6f160cd90941f870b4d18dd2100a9cc198c0b286`
- License: MIT, copyright 2026-present Dr_rOot (see `LICENSE`; KAROX
  modifications are copyright Karo under the same terms).

Imported verbatim except for: the upstream `.git`, `.github/` (CI and release
workflows, store ruleset JSON), `AGENTS.md`, `.claude/`, `pnpm-lock.yaml`,
`pnpm-workspace.yaml` and `.gitignore`. The `patches/` directory moved to the
repository root and the pnpm settings moved into the root
`pnpm-workspace.yaml`; the Biome configuration became overrides in the root
`biome.json`.

## What changed on top of upstream

1. **Kebab-case file names.** The repository enforces kebab-case source files
   (`pnpm run check:file-names` and Biome `useFilenamingConvention`), so every
   PascalCase and camelCase file and directory was renamed and all imports,
   mocks, configuration and documentation references were rewritten. The
   Swift sources under `native/safari/` keep their Swift names. The map is
   below; use it to locate the counterpart of an upstream path when
   cherry-picking a later upstream change.
2. **KAROX branding.** User-visible strings, locales, the store listing, links,
   icons and the Firefox add-on ID (`karox-extension@karo-02.github.io`).
   The native-messaging host is `app.karox.bridge`, the bridge candidate ports
   are 16812-16816, and the build defines are `__KAROX_BUILD__` and
   `__KAROX_DEV_PAIR_BACKOFF_MS__` (environment variables `KAROX_BUILD` and
   `KAROX_DEV_PAIR_BACKOFF_MS`). No Chromium `key` is embedded in the manifest.
3. **KAROX-only discovery.** `/discovery` documents must carry
   `product: "karox"`; Motrix and other bridges that share the
   `motrix-bridge` app id are ignored (local sweep and remote discovery).
4. **`karox/capabilities`.** Called once after `motrix/initialized`; the result
   is stored per backend and `MethodNotFound` means "not a KAROX peer".

## Identifiers deliberately kept from upstream

These are wire-level compatibility contracts (or must stay mergeable with
upstream) and must stay byte-identical. `src/__tests__/protocol-identifiers.test.ts`
guards them.

- `'motrix-bridge'` (discovery `app` id, bound into the MBP1 transcript as
  `enc("motrix-bridge")`) and the `motrix-bridge.v1` WebSocket subprotocol.
- The `X-Motrix-Bridge` request header.
- Every `MBP1/...` domain-separation label and transcript constant.
- `motrix/*` MDXP method names (`motrix/initialize`, `motrix/initialized`) and
  `$/...` notifications.
- `@motrix/mdxp` imports and its `Methods`/`Notifications` members.
- Internal-only names: TypeScript identifiers such as `MotrixServerEndpoint`,
  `chrome.storage` keys (`motrix.*`), message and DOM names (`motrix-sniffer`,
  `__motrixSniffer`), and test-only `*.motrix.example` hosts. They are not
  user-visible; keeping them keeps upstream merges cheap.
- The Safari pipeline (`native/safari/`, `scripts/safari-*`,
  `scripts/safari_release.py`, `src/shared/safari-native.ts`) keeps the Motrix
  bundle identifiers (`app.motrix.safari.*`, `app.motrix.shared*`) and product
  names. Safari is deferred and not released; migrate its identity together
  with the Safari work.

## Attribution and adapted code

The options Help tab shows the non-localized credit "Based on Motrix
Extension" linking to the upstream repository.

Logic from the MIT-licensed
[rayburst-connect](https://github.com/AnInsomniacy/rayburst-connect)
extension (copyright 2026 AnInsomniac, commit
`9368dc88e12cd00beeabff634f753dfec6242f43`) will be re-implemented in this
package in later work packages (takeover filter pipeline, site rules, media
rules, diagnostics journal, settings backup). Nothing from it has been copied
yet. When code is adapted, add the attribution here, to `LICENSE` and to
`THIRD_PARTY_NOTICES.md` in the same change.

## File rename map

Paths are relative to `packages/extension/`. Left: upstream path at the fork
point. Right: path in KAROX.

| Upstream | KAROX |
| --- | --- |
| `buildVariantPlugin.ts` | `build-variant-plugin.ts` |
| `scripts/safari-release.py` | `scripts/safari_release.py` |
| `src/adapters/SiteAdapter.ts` | `src/adapters/site-adapter.ts` |
| `src/adapters/__tests__/SiteAdapter.test.ts` | `src/adapters/__tests__/site-adapter.test.ts` |
| `src/background/AdapterRegistry.ts` | `src/background/adapter-registry.ts` |
| `src/background/AutoOpenPopupService.ts` | `src/background/auto-open-popup-service.ts` |
| `src/background/BackendOperationCoordinator.ts` | `src/background/backend-operation-coordinator.ts` |
| `src/background/BootstrapProvider.ts` | `src/background/bootstrap-provider.ts` |
| `src/background/BrowserWebSocketStream.ts` | `src/background/browser-web-socket-stream.ts` |
| `src/background/ConnectionDiagnostics.ts` | `src/background/connection-diagnostics.ts` |
| `src/background/ConnectionGate.ts` | `src/background/connection-gate.ts` |
| `src/background/ConnectionManager.ts` | `src/background/connection-manager.ts` |
| `src/background/DownloadConfirmationService.ts` | `src/background/download-confirmation-service.ts` |
| `src/background/DownloadSubmissionService.ts` | `src/background/download-submission-service.ts` |
| `src/background/EndpointCatalogService.ts` | `src/background/endpoint-catalog-service.ts` |
| `src/background/EndpointConfigStore.ts` | `src/background/endpoint-config-store.ts` |
| `src/background/EnvelopeWebSocketStream.ts` | `src/background/envelope-web-socket-stream.ts` |
| `src/background/MediaReportLimiter.ts` | `src/background/media-report-limiter.ts` |
| `src/background/MediaStore.ts` | `src/background/media-store.ts` |
| `src/background/MediaThumbnailBroker.ts` | `src/background/media-thumbnail-broker.ts` |
| `src/background/MessageBus.ts` | `src/background/message-bus.ts` |
| `src/background/NativeBootstrap.ts` | `src/background/native-bootstrap.ts` |
| `src/background/NotificationOutbox.ts` | `src/background/notification-outbox.ts` |
| `src/background/NotificationsConfigStore.ts` | `src/background/notifications-config-store.ts` |
| `src/background/PairingEndpointService.ts` | `src/background/pairing-endpoint-service.ts` |
| `src/background/RemoteBackendPolicyStore.ts` | `src/background/remote-backend-policy-store.ts` |
| `src/background/RpcRecovery.ts` | `src/background/rpc-recovery.ts` |
| `src/background/SafariBootstrap.ts` | `src/background/safari-bootstrap.ts` |
| `src/background/SafariNotificationTransport.ts` | `src/background/safari-notification-transport.ts` |
| `src/background/TakeoverConfigStore.ts` | `src/background/takeover-config-store.ts` |
| `src/background/TaskEventStore.ts` | `src/background/task-event-store.ts` |
| `src/background/UrlResolutionDispatcher.ts` | `src/background/url-resolution-dispatcher.ts` |
| `src/background/WebSocketClient.ts` | `src/background/web-socket-client.ts` |
| `src/background/WebSocketFrameChannel.ts` | `src/background/web-socket-frame-channel.ts` |
| `src/background/__tests__/AdapterRegistry.test.ts` | `src/background/__tests__/adapter-registry.test.ts` |
| `src/background/__tests__/AutoOpenPopupService.test.ts` | `src/background/__tests__/auto-open-popup-service.test.ts` |
| `src/background/__tests__/BrowserWebSocketStream.test.ts` | `src/background/__tests__/browser-web-socket-stream.test.ts` |
| `src/background/__tests__/ConnectionDiagnostics.test.ts` | `src/background/__tests__/connection-diagnostics.test.ts` |
| `src/background/__tests__/ConnectionGate.test.ts` | `src/background/__tests__/connection-gate.test.ts` |
| `src/background/__tests__/ConnectionManager.capabilities.test.ts` | `src/background/__tests__/connection-manager.capabilities.test.ts` |
| `src/background/__tests__/ConnectionManager.mbp1.test.ts` | `src/background/__tests__/connection-manager.mbp1.test.ts` |
| `src/background/__tests__/ConnectionManager.test.ts` | `src/background/__tests__/connection-manager.test.ts` |
| `src/background/__tests__/DownloadConfirmationRecovery.test.ts` | `src/background/__tests__/download-confirmation-recovery.test.ts` |
| `src/background/__tests__/DownloadConfirmationService.test.ts` | `src/background/__tests__/download-confirmation-service.test.ts` |
| `src/background/__tests__/DownloadSubmissionService.test.ts` | `src/background/__tests__/download-submission-service.test.ts` |
| `src/background/__tests__/EndpointCatalogService.test.ts` | `src/background/__tests__/endpoint-catalog-service.test.ts` |
| `src/background/__tests__/EndpointConfigStore.test.ts` | `src/background/__tests__/endpoint-config-store.test.ts` |
| `src/background/__tests__/EnvelopeWebSocketStream.test.ts` | `src/background/__tests__/envelope-web-socket-stream.test.ts` |
| `src/background/__tests__/MediaReportLimiter.test.ts` | `src/background/__tests__/media-report-limiter.test.ts` |
| `src/background/__tests__/MediaStore.test.ts` | `src/background/__tests__/media-store.test.ts` |
| `src/background/__tests__/MediaThumbnailBroker.test.ts` | `src/background/__tests__/media-thumbnail-broker.test.ts` |
| `src/background/__tests__/MessageBus.test.ts` | `src/background/__tests__/message-bus.test.ts` |
| `src/background/__tests__/NativeBootstrap.test.ts` | `src/background/__tests__/native-bootstrap.test.ts` |
| `src/background/__tests__/NotificationOutbox.test.ts` | `src/background/__tests__/notification-outbox.test.ts` |
| `src/background/__tests__/NotificationsConfigStore.test.ts` | `src/background/__tests__/notifications-config-store.test.ts` |
| `src/background/__tests__/PairingEndpointService.test.ts` | `src/background/__tests__/pairing-endpoint-service.test.ts` |
| `src/background/__tests__/RemoteBackendPolicyStore.test.ts` | `src/background/__tests__/remote-backend-policy-store.test.ts` |
| `src/background/__tests__/RpcRecovery.test.ts` | `src/background/__tests__/rpc-recovery.test.ts` |
| `src/background/__tests__/SafariBootstrap.test.ts` | `src/background/__tests__/safari-bootstrap.test.ts` |
| `src/background/__tests__/SafariNotificationTransport.test.ts` | `src/background/__tests__/safari-notification-transport.test.ts` |
| `src/background/__tests__/TakeoverConfigStore.test.ts` | `src/background/__tests__/takeover-config-store.test.ts` |
| `src/background/__tests__/TaskEventStore.test.ts` | `src/background/__tests__/task-event-store.test.ts` |
| `src/background/__tests__/UrlResolutionDispatcher.test.ts` | `src/background/__tests__/url-resolution-dispatcher.test.ts` |
| `src/background/__tests__/WebSocketClient.test.ts` | `src/background/__tests__/web-socket-client.test.ts` |
| `src/background/__tests__/WebSocketFrameChannel.test.ts` | `src/background/__tests__/web-socket-frame-channel.test.ts` |
| `src/background/__tests__/classifyConnectError.test.ts` | `src/background/__tests__/classify-connect-error.test.ts` |
| `src/background/__tests__/downloadConfirmation.test.ts` | `src/background/__tests__/download-confirmation.test.ts` |
| `src/background/__tests__/downloadDirectories.test.ts` | `src/background/__tests__/download-directories.test.ts` |
| `src/background/__tests__/localeSync.test.ts` | `src/background/__tests__/locale-sync.test.ts` |
| `src/background/__tests__/logLevelSync.test.ts` | `src/background/__tests__/log-level-sync.test.ts` |
| `src/background/__tests__/manualTask.test.ts` | `src/background/__tests__/manual-task.test.ts` |
| `src/background/__tests__/mediaSubmission.test.ts` | `src/background/__tests__/media-submission.test.ts` |
| `src/background/__tests__/mediaTrust.test.ts` | `src/background/__tests__/media-trust.test.ts` |
| `src/background/__tests__/networkMediaCapture.test.ts` | `src/background/__tests__/network-media-capture.test.ts` |
| `src/background/__tests__/notificationSettings.test.ts` | `src/background/__tests__/notification-settings.test.ts` |
| `src/background/__tests__/pairNudge.test.ts` | `src/background/__tests__/pair-nudge.test.ts` |
| `src/background/__tests__/popupDownloads.test.ts` | `src/background/__tests__/popup-downloads.test.ts` |
| `src/background/__tests__/resolvePageDownload.test.ts` | `src/background/__tests__/resolve-page-download.test.ts` |
| `src/background/__tests__/takeoverSettings.test.ts` | `src/background/__tests__/takeover-settings.test.ts` |
| `src/background/__tests__/taskReveal.test.ts` | `src/background/__tests__/task-reveal.test.ts` |
| `src/background/autoPopup.ts` | `src/background/auto-popup.ts` |
| `src/background/badge/BadgeController.ts` | `src/background/badge/badge-controller.ts` |
| `src/background/badge/BadgeErrorStore.ts` | `src/background/badge/badge-error-store.ts` |
| `src/background/badge/__tests__/BadgeController.test.ts` | `src/background/badge/__tests__/badge-controller.test.ts` |
| `src/background/badge/__tests__/BadgeErrorStore.test.ts` | `src/background/badge/__tests__/badge-error-store.test.ts` |
| `src/background/badge/__tests__/computeBadge.test.ts` | `src/background/badge/__tests__/compute-badge.test.ts` |
| `src/background/badge/computeBadge.ts` | `src/background/badge/compute-badge.ts` |
| `src/background/capture/MediaCredentialStore.ts` | `src/background/capture/media-credential-store.ts` |
| `src/background/capture/__tests__/MediaCredentialStore.test.ts` | `src/background/capture/__tests__/media-credential-store.test.ts` |
| `src/background/capture/__tests__/buildMediaSubmitParams.test.ts` | `src/background/capture/__tests__/build-media-submit-params.test.ts` |
| `src/background/capture/__tests__/buildSubmitParams.test.ts` | `src/background/capture/__tests__/build-submit-params.test.ts` |
| `src/background/capture/__tests__/mediaCredentials.test.ts` | `src/background/capture/__tests__/media-credentials.test.ts` |
| `src/background/capture/__tests__/normalizeTarget.test.ts` | `src/background/capture/__tests__/normalize-target.test.ts` |
| `src/background/capture/__tests__/pageCookies.test.ts` | `src/background/capture/__tests__/page-cookies.test.ts` |
| `src/background/capture/__tests__/probeSize.test.ts` | `src/background/capture/__tests__/probe-size.test.ts` |
| `src/background/capture/__tests__/replayFidelity.test.ts` | `src/background/capture/__tests__/replay-fidelity.test.ts` |
| `src/background/capture/__tests__/sensitiveDomains.test.ts` | `src/background/capture/__tests__/sensitive-domains.test.ts` |
| `src/background/capture/buildMediaSubmitParams.ts` | `src/background/capture/build-media-submit-params.ts` |
| `src/background/capture/buildSubmitParams.ts` | `src/background/capture/build-submit-params.ts` |
| `src/background/capture/mediaCredentials.ts` | `src/background/capture/media-credentials.ts` |
| `src/background/capture/normalizeTarget.ts` | `src/background/capture/normalize-target.ts` |
| `src/background/capture/pageCookies.ts` | `src/background/capture/page-cookies.ts` |
| `src/background/capture/probeSize.ts` | `src/background/capture/probe-size.ts` |
| `src/background/capture/replayFidelity.ts` | `src/background/capture/replay-fidelity.ts` |
| `src/background/capture/sensitiveDomains.ts` | `src/background/capture/sensitive-domains.ts` |
| `src/background/confirmedDownload.ts` | `src/background/confirmed-download.ts` |
| `src/background/contextMenu/__tests__/download.test.ts` | `src/background/context-menu/__tests__/download.test.ts` |
| `src/background/contextMenu/__tests__/register.test.ts` | `src/background/context-menu/__tests__/register.test.ts` |
| `src/background/contextMenu/download.ts` | `src/background/context-menu/download.ts` |
| `src/background/contextMenu/register.ts` | `src/background/context-menu/register.ts` |
| `src/background/createBootstrapProvider.ts` | `src/background/create-bootstrap-provider.ts` |
| `src/background/downloadConfirmation.ts` | `src/background/download-confirmation.ts` |
| `src/background/downloadDirectories.ts` | `src/background/download-directories.ts` |
| `src/background/handoff/__tests__/makeOps.test.ts` | `src/background/handoff/__tests__/make-ops.test.ts` |
| `src/background/handoff/__tests__/runHandoff.test.ts` | `src/background/handoff/__tests__/run-handoff.test.ts` |
| `src/background/handoff/makeOps.ts` | `src/background/handoff/make-ops.ts` |
| `src/background/handoff/runHandoff.ts` | `src/background/handoff/run-handoff.ts` |
| `src/background/interception/__tests__/confirmDownload.test.ts` | `src/background/interception/__tests__/confirm-download.test.ts` |
| `src/background/interception/__tests__/holdController.test.ts` | `src/background/interception/__tests__/hold-controller.test.ts` |
| `src/background/interception/__tests__/webRequestEarly.test.ts` | `src/background/interception/__tests__/web-request-early.test.ts` |
| `src/background/interception/confirmDownload.ts` | `src/background/interception/confirm-download.ts` |
| `src/background/interception/firefoxMetadata.ts` | `src/background/interception/firefox-metadata.ts` |
| `src/background/interception/holdController.ts` | `src/background/interception/hold-controller.ts` |
| `src/background/interception/webRequestEarly.ts` | `src/background/interception/web-request-early.ts` |
| `src/background/localeSync.ts` | `src/background/locale-sync.ts` |
| `src/background/logLevelSync.ts` | `src/background/log-level-sync.ts` |
| `src/background/manualTask.ts` | `src/background/manual-task.ts` |
| `src/background/mediaSubmission.ts` | `src/background/media-submission.ts` |
| `src/background/mediaTrust.ts` | `src/background/media-trust.ts` |
| `src/background/networkMediaCapture.ts` | `src/background/network-media-capture.ts` |
| `src/background/notificationSettings.ts` | `src/background/notification-settings.ts` |
| `src/background/pairNudge.ts` | `src/background/pair-nudge.ts` |
| `src/background/policy/__tests__/decideTakeover.test.ts` | `src/background/policy/__tests__/decide-takeover.test.ts` |
| `src/background/policy/decideTakeover.ts` | `src/background/policy/decide-takeover.ts` |
| `src/background/popupDownloads.ts` | `src/background/popup-downloads.ts` |
| `src/background/takeoverSettings.ts` | `src/background/takeover-settings.ts` |
| `src/background/taskReveal.ts` | `src/background/task-reveal.ts` |
| `src/components/useNotificationCapability.ts` | `src/components/use-notification-capability.ts` |
| `src/components/useTakeoverPairing.ts` | `src/components/use-takeover-pairing.ts` |
| `src/content/ContentRuntime.ts` | `src/content/content-runtime.ts` |
| `src/content/__tests__/ContentRuntime.test.ts` | `src/content/__tests__/content-runtime.test.ts` |
| `src/content/__tests__/imageThumbnail.test.ts` | `src/content/__tests__/image-thumbnail.test.ts` |
| `src/content/__tests__/mediaBodySniffer.test.ts` | `src/content/__tests__/media-body-sniffer.test.ts` |
| `src/content/__tests__/mediaSniffer.security.test.ts` | `src/content/__tests__/media-sniffer.security.test.ts` |
| `src/content/__tests__/mediaSniffer.test.ts` | `src/content/__tests__/media-sniffer.test.ts` |
| `src/content/__tests__/mediaSniffer.webstore.test.ts` | `src/content/__tests__/media-sniffer.webstore.test.ts` |
| `src/content/imageThumbnail.ts` | `src/content/image-thumbnail.ts` |
| `src/content/mediaBodySniffer.ts` | `src/content/media-body-sniffer.ts` |
| `src/content/mediaSniffer.ts` | `src/content/media-sniffer.ts` |
| `src/content/youtube/__tests__/buildYoutubeMux.test.ts` | `src/content/youtube/__tests__/build-youtube-mux.test.ts` |
| `src/content/youtube/__tests__/extractStreams.test.ts` | `src/content/youtube/__tests__/extract-streams.test.ts` |
| `src/content/youtube/__tests__/youtubeSniffer.test.ts` | `src/content/youtube/__tests__/youtube-sniffer.test.ts` |
| `src/content/youtube/buildYoutubeMux.ts` | `src/content/youtube/build-youtube-mux.ts` |
| `src/content/youtube/extractStreams.ts` | `src/content/youtube/extract-streams.ts` |
| `src/content/youtube/youtubeSniffer.ts` | `src/content/youtube/youtube-sniffer.ts` |
| `src/options/App.tsx` | `src/options/app.tsx` |
| `src/options/SettingPanel.tsx` | `src/options/setting-panel.tsx` |
| `src/options/__tests__/App.test.tsx` | `src/options/__tests__/app.test.tsx` |
| `src/options/__tests__/takeoverForm.test.ts` | `src/options/__tests__/takeover-form.test.ts` |
| `src/options/components/SettingRow.tsx` | `src/options/components/setting-row.tsx` |
| `src/options/components/SettingSection.tsx` | `src/options/components/setting-section.tsx` |
| `src/options/components/SettingsTabForm.tsx` | `src/options/components/settings-tab-form.tsx` |
| `src/options/components/__tests__/SettingSection.test.tsx` | `src/options/components/__tests__/setting-section.test.tsx` |
| `src/options/components/__tests__/SettingsTabForm.test.tsx` | `src/options/components/__tests__/settings-tab-form.test.tsx` |
| `src/options/integration/BackendListSection.tsx` | `src/options/integration/backend-list-section.tsx` |
| `src/options/integration/BackendPairingSection.tsx` | `src/options/integration/backend-pairing-section.tsx` |
| `src/options/integration/PairingDialog.tsx` | `src/options/integration/pairing-dialog.tsx` |
| `src/options/integration/RemoteServerCard.tsx` | `src/options/integration/remote-server-card.tsx` |
| `src/options/integration/ServerEditorDialog.tsx` | `src/options/integration/server-editor-dialog.tsx` |
| `src/options/integration/useIntegrationSettings.ts` | `src/options/integration/use-integration-settings.ts` |
| `src/options/sections/AppearanceSection.tsx` | `src/options/sections/appearance-section.tsx` |
| `src/options/sections/NotificationsSection.tsx` | `src/options/sections/notifications-section.tsx` |
| `src/options/sections/TakeoverSection.tsx` | `src/options/sections/takeover-section.tsx` |
| `src/options/sections/TaskPanelSection.tsx` | `src/options/sections/task-panel-section.tsx` |
| `src/options/tabs/DownloadTab.tsx` | `src/options/tabs/download-tab.tsx` |
| `src/options/tabs/GeneralTab.tsx` | `src/options/tabs/general-tab.tsx` |
| `src/options/tabs/HelpTab.tsx` | `src/options/tabs/help-tab.tsx` |
| `src/options/tabs/IntegrationTab.tsx` | `src/options/tabs/integration-tab.tsx` |
| `src/options/tabs/__tests__/DownloadTab.test.tsx` | `src/options/tabs/__tests__/download-tab.test.tsx` |
| `src/options/tabs/__tests__/GeneralTab.appearance.test.tsx` | `src/options/tabs/__tests__/general-tab.appearance.test.tsx` |
| `src/options/tabs/__tests__/GeneralTab.safari-notifications.test.tsx` | `src/options/tabs/__tests__/general-tab.safari-notifications.test.tsx` |
| `src/options/tabs/__tests__/GeneralTab.test.tsx` | `src/options/tabs/__tests__/general-tab.test.tsx` |
| `src/options/tabs/__tests__/HelpTab.test.tsx` | `src/options/tabs/__tests__/help-tab.test.tsx` |
| `src/options/tabs/__tests__/IntegrationTab.test.tsx` | `src/options/tabs/__tests__/integration-tab.test.tsx` |
| `src/options/takeoverForm.ts` | `src/options/takeover-form.ts` |
| `src/options/useTakeoverAvailability.ts` | `src/options/use-takeover-availability.ts` |
| `src/options/zodFormResolver.ts` | `src/options/zod-form-resolver.ts` |
| `src/popup/App.tsx` | `src/popup/app.tsx` |
| `src/popup/BackendSelector.tsx` | `src/popup/backend-selector.tsx` |
| `src/popup/CompactPopupLayout.tsx` | `src/popup/compact-popup-layout.tsx` |
| `src/popup/ConnectionDiagnosis.tsx` | `src/popup/connection-diagnosis.tsx` |
| `src/popup/ConnectionPanel.tsx` | `src/popup/connection-panel.tsx` |
| `src/popup/ConnectionStatusPanel.tsx` | `src/popup/connection-status-panel.tsx` |
| `src/popup/ControlPanel.tsx` | `src/popup/control-panel.tsx` |
| `src/popup/CopyConnectionDiagnostics.tsx` | `src/popup/copy-connection-diagnostics.tsx` |
| `src/popup/DashboardTile.tsx` | `src/popup/dashboard-tile.tsx` |
| `src/popup/DownloadActivity.tsx` | `src/popup/download-activity.tsx` |
| `src/popup/DownloadConfirmationDialog.tsx` | `src/popup/download-confirmation-dialog.tsx` |
| `src/popup/DownloadDirectoryConnection.tsx` | `src/popup/download-directory-connection.tsx` |
| `src/popup/DownloadDirectoryField.tsx` | `src/popup/download-directory-field.tsx` |
| `src/popup/ImageQuickFilterPopover.tsx` | `src/popup/image-quick-filter-popover.tsx` |
| `src/popup/InstancePicker.tsx` | `src/popup/instance-picker.tsx` |
| `src/popup/MediaPanel.tsx` | `src/popup/media-panel.tsx` |
| `src/popup/PairingCodePanel.tsx` | `src/popup/pairing-code-panel.tsx` |
| `src/popup/PairingPromptDialog.tsx` | `src/popup/pairing-prompt-dialog.tsx` |
| `src/popup/PopupTile.tsx` | `src/popup/popup-tile.tsx` |
| `src/popup/QuickAddTaskDialog.tsx` | `src/popup/quick-add-task-dialog.tsx` |
| `src/popup/QuickSettingsPanel.tsx` | `src/popup/quick-settings-panel.tsx` |
| `src/popup/RpcNotice.tsx` | `src/popup/rpc-notice.tsx` |
| `src/popup/SpeedTile.tsx` | `src/popup/speed-tile.tsx` |
| `src/popup/TaskOptionsFields.tsx` | `src/popup/task-options-fields.tsx` |
| `src/popup/__tests__/App.test.tsx` | `src/popup/__tests__/app.test.tsx` |
| `src/popup/__tests__/ConnectionStatusPanel.test.tsx` | `src/popup/__tests__/connection-status-panel.test.tsx` |
| `src/popup/__tests__/ControlPanel.test.tsx` | `src/popup/__tests__/control-panel.test.tsx` |
| `src/popup/__tests__/DashboardTile.test.tsx` | `src/popup/__tests__/dashboard-tile.test.tsx` |
| `src/popup/__tests__/DownloadConfirmationDialog.test.tsx` | `src/popup/__tests__/download-confirmation-dialog.test.tsx` |
| `src/popup/__tests__/DownloadDirectoryField.test.tsx` | `src/popup/__tests__/download-directory-field.test.tsx` |
| `src/popup/__tests__/ImageQuickFilterPopover.test.tsx` | `src/popup/__tests__/image-quick-filter-popover.test.tsx` |
| `src/popup/__tests__/InstancePicker.test.tsx` | `src/popup/__tests__/instance-picker.test.tsx` |
| `src/popup/__tests__/MediaPanel.test.tsx` | `src/popup/__tests__/media-panel.test.tsx` |
| `src/popup/__tests__/PairingCodePanel.test.tsx` | `src/popup/__tests__/pairing-code-panel.test.tsx` |
| `src/popup/__tests__/PopupTile.test.tsx` | `src/popup/__tests__/popup-tile.test.tsx` |
| `src/popup/__tests__/QuickAddTaskDialog.test.tsx` | `src/popup/__tests__/quick-add-task-dialog.test.tsx` |
| `src/popup/__tests__/QuickSettingsPanel.test.tsx` | `src/popup/__tests__/quick-settings-panel.test.tsx` |
| `src/popup/__tests__/connectionDiagnostics.test.ts` | `src/popup/__tests__/connection-diagnostics.test.ts` |
| `src/popup/__tests__/imagePreview.test.ts` | `src/popup/__tests__/image-preview.test.ts` |
| `src/popup/__tests__/imageQuickFilters.test.ts` | `src/popup/__tests__/image-quick-filters.test.ts` |
| `src/popup/__tests__/useAutoPopupReceipt.test.ts` | `src/popup/__tests__/use-auto-popup-receipt.test.ts` |
| `src/popup/__tests__/useControlPanel.test.ts` | `src/popup/__tests__/use-control-panel.test.ts` |
| `src/popup/__tests__/useCurrentSite.test.ts` | `src/popup/__tests__/use-current-site.test.ts` |
| `src/popup/__tests__/usePageMedia.test.ts` | `src/popup/__tests__/use-page-media.test.ts` |
| `src/popup/__tests__/usePopupState.test.ts` | `src/popup/__tests__/use-popup-state.test.ts` |
| `src/popup/__tests__/useQuickAddTask.test.ts` | `src/popup/__tests__/use-quick-add-task.test.ts` |
| `src/popup/__tests__/useQuickSettings.test.ts` | `src/popup/__tests__/use-quick-settings.test.ts` |
| `src/popup/connectionDiagnostics.ts` | `src/popup/connection-diagnostics.ts` |
| `src/popup/imagePreview.ts` | `src/popup/image-preview.ts` |
| `src/popup/imageQuickFilters.ts` | `src/popup/image-quick-filters.ts` |
| `src/popup/previewConfirmation.ts` | `src/popup/preview-confirmation.ts` |
| `src/popup/previewTasks.tsx` | `src/popup/preview-tasks.tsx` |
| `src/popup/snapshotEqual.ts` | `src/popup/snapshot-equal.ts` |
| `src/popup/useAutoPopupReceipt.ts` | `src/popup/use-auto-popup-receipt.ts` |
| `src/popup/useControlPanel.ts` | `src/popup/use-control-panel.ts` |
| `src/popup/useCurrentSite.ts` | `src/popup/use-current-site.ts` |
| `src/popup/usePageMedia.ts` | `src/popup/use-page-media.ts` |
| `src/popup/usePopupState.ts` | `src/popup/use-popup-state.ts` |
| `src/popup/useQuickAddTask.ts` | `src/popup/use-quick-add-task.ts` |
| `src/popup/useQuickSettings.ts` | `src/popup/use-quick-settings.ts` |
| `src/shared/LocaleProvider.tsx` | `src/shared/locale-provider.tsx` |
| `src/shared/__tests__/LocaleProvider.test.tsx` | `src/shared/__tests__/locale-provider.test.tsx` |
| `src/shared/__tests__/autoPopupCapabilities.test.ts` | `src/shared/__tests__/auto-popup-capabilities.test.ts` |
| `src/shared/__tests__/buildFlags.test.ts` | `src/shared/__tests__/build-flags.test.ts` |
| `src/shared/__tests__/chromiumStartup.test.ts` | `src/shared/__tests__/chromium-startup.test.ts` |
| `src/shared/__tests__/errorCopy.test.ts` | `src/shared/__tests__/error-copy.test.ts` |
| `src/shared/__tests__/localeStore.test.ts` | `src/shared/__tests__/locale-store.test.ts` |
| `src/shared/__tests__/logLevel.test.ts` | `src/shared/__tests__/log-level.test.ts` |
| `src/shared/__tests__/manualTask.test.ts` | `src/shared/__tests__/manual-task.test.ts` |
| `src/shared/__tests__/siteExclusion.test.ts` | `src/shared/__tests__/site-exclusion.test.ts` |
| `src/shared/__tests__/taskOptions.test.ts` | `src/shared/__tests__/task-options.test.ts` |
| `src/shared/__tests__/themeStore.test.ts` | `src/shared/__tests__/theme-store.test.ts` |
| `src/shared/autoPopup.ts` | `src/shared/auto-popup.ts` |
| `src/shared/browserKind.ts` | `src/shared/browser-kind.ts` |
| `src/shared/buildFlags.ts` | `src/shared/build-flags.ts` |
| `src/shared/connectionDiagnostics.ts` | `src/shared/connection-diagnostics.ts` |
| `src/shared/controlPanelEvents.ts` | `src/shared/control-panel-events.ts` |
| `src/shared/downloadConfirmation.ts` | `src/shared/download-confirmation.ts` |
| `src/shared/downloadDirectories.ts` | `src/shared/download-directories.ts` |
| `src/shared/downloadErrorCopy.ts` | `src/shared/download-error-copy.ts` |
| `src/shared/errorCopy.ts` | `src/shared/error-copy.ts` |
| `src/shared/localeStore.ts` | `src/shared/locale-store.ts` |
| `src/shared/logLevel.ts` | `src/shared/log-level.ts` |
| `src/shared/manualTask.ts` | `src/shared/manual-task.ts` |
| `src/shared/pairingNavigation.ts` | `src/shared/pairing-navigation.ts` |
| `src/shared/platformCapabilities.ts` | `src/shared/platform-capabilities.ts` |
| `src/shared/safariNative.ts` | `src/shared/safari-native.ts` |
| `src/shared/siteExclusion.ts` | `src/shared/site-exclusion.ts` |
| `src/shared/supportedLocales.ts` | `src/shared/supported-locales.ts` |
| `src/shared/takeoverAvailability.ts` | `src/shared/takeover-availability.ts` |
| `src/shared/taskOptions.ts` | `src/shared/task-options.ts` |
| `src/shared/themeStore.ts` | `src/shared/theme-store.ts` |
