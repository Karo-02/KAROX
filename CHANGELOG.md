# Changelog

All notable changes to **KAROX** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Legal & open-source governance suite: `LICENSE-APACHE`, `NOTICE`, `TRADEMARKS.md`, `SUPPORT.md`, `CHANGELOG.md`, Developer Certificate of Origin (DCO 1.1) terms in `CONTRIBUTING.md`, GitHub Issue Forms, Pull Request Template, `CODEOWNERS`, and `dependabot.yml`.
- Dual-licensing (`MIT OR Apache-2.0`) metadata on original KAROX subsystems (`crates/karox-core`, `apps/karox-flutter`).
- Persian documentation ([`docs/README.fa.md`](docs/README.fa.md)) and comprehensive `.gitignore`.

### Fixed
- **Browser Extension Options Layout**: Fixed vertical tab orientation and height clamping so the left navigation rail (`220px`) renders cleanly alongside settings panels without overlapping.
- **Responsive Layout & Queue Controls**: Eliminated horizontal scrollbars across Downloads viewports, fixed top navigation bar wrapping, added contextual queue `Start Queue` / `Pause Queue` dropdown controls and `Delete All Completed` action.

## [1.0.1] - 2026-11-18

### Added
- Multiplatform builds workflow targeting Windows (`NSIS` & portable ZIP), macOS ARM64 (`DMG` & `ZIP` + native macOS bundle), Linux (`AppImage`, `.deb`, `.rpm`, `.pacman`, plus native bundle), Android (`.apk`), iOS (unsigned `.ipa`), and Chrome/Firefox browser extension (`.zip`).
- IDM-style dual download staging modes (**Direct** vs **Temp-Folder Staging**) configurable in Settings.
- Exact UI redesign with dark/light theme refinement, real-time disk monitor, engine status bar, and cohesive popup windows with branded app icons.

## [1.0.0] - 2026-10-22

### Added
- Initial KAROX release built on Motrix Turbo.
- Named download queues with IDM-style scheduler, per-queue concurrency, speed limits, retries, and post-completion actions.
- Link capture dialog (`Download file info`) for clipboard, web-shell paste, browser extension, and `karox://` links.
- Batch link submission (up to 2,000 links) and `Delete All Completed` / queue restart behavior.
- Docker server runtime (`ghcr.io/karo-02/karox-server`) and first-launch copy-only migration from Motrix profiles.

[Unreleased]: https://github.com/Karo-02/KAROX/compare/v1.0.1...main
[1.0.1]: https://github.com/Karo-02/KAROX/releases/tag/v1.0.1
[1.0.0]: https://github.com/Karo-02/KAROX/releases/tag/v1.0.0
