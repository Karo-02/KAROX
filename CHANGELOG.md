# Changelog

All notable changes to **KAROX** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-11-25

### Added
- **Exact UI Redesign & Theme Refinement**: Modern minimal dark/light interface with `Manrope` / `Vazirmatn` / `Inter` typography, branded popup/dialog window icons, real-time disk monitor, network speedometers, and engine status bar.
- **IDM-Style Download Queues & Contextual Controls**: Named queues with dedicated scheduler, per-queue concurrency, speed limits, retries, completion actions, contextual `Start Queue` / `Pause Queue` dropdown selectors, and one-click `Delete All Completed` cleanup.
- **Dual Staging Modes**: User-selectable **Direct** mode and **Temp-Folder Staging** (`Download Data`) chunk-assembly pipeline in Settings.
- **Responsive Design**: Adaptive wrapping action toolbars, fixed single-line navigation header, and zero horizontal scrollbars across viewports.
- **Multiplatform Suite**:
  - Desktop installers for Windows (`NSIS Setup` + Portable ZIP), macOS ARM64 (`DMG` + `ZIP` + Native Flutter/Rust bundle), and Linux (`AppImage`, `.deb`, `.rpm`, `.pacman`, `.flatpak`, + Native bundle).
  - Mobile applications for Android (`.apk` with multi-ABI `karox-core` Rust FFI) and iOS (unsigned `.ipa`).
  - Browser extension (`@karox/extension`) for Chromium & Firefox (Manifest V3) with fixed vertical sidebar options rail and link capture/batch support (up to 2,000 links).
  - Headless Docker/Web Server runtime (`ghcr.io/karo-02/karox-server`) for NAS deployments.
- **Open-Source Legal & Governance Foundation**: `LICENSE` (MIT), `LICENSE-APACHE` (Apache 2.0 dual-license for original native modules), `NOTICE`, `TRADEMARKS.md`, `CONTRIBUTING.md` (with DCO 1.1), `SECURITY.md`, `SUPPORT.md`, `CODEOWNERS`, Issue Forms, PR Template, and Dependabot configuration.

[1.0.0]: https://github.com/Karo-02/KAROX/releases/tag/v1.0.0
