<div align="center">

<img src="public/app-icon.png" alt="KAROX Logo" width="96" height="96" />

# KAROX

**Next-Generation Multiplatform Download Manager & Queue Scheduler**

[![GitHub Release](https://img.shields.io/github/v/release/Karo-02/KAROX?color=2E6BEA&label=Release&logo=github)](https://github.com/Karo-02/KAROX/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platforms](https://img.shields.io/badge/Platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android%20%7C%20iOS%20%7C%20Docker-brightgreen.svg)]()
[![Engine](https://img.shields.io/badge/Engine-aria2%20v1.37.0-orange.svg)]()
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)]()
[![Rust](https://img.shields.io/badge/Rust-2021-black?logo=rust&logoColor=white)]()
[![Flutter](https://img.shields.io/badge/Flutter-3.x-02569B?logo=flutter&logoColor=white)]()

[English](README.md) | [فارسی](docs/README.fa.md) | [简体中文](README.zh-CN.md)

</div>

---

## 🌟 Overview

**KAROX** is a modern, high-performance, open-source download manager and automated scheduler engineered for desktop, mobile, and server/NAS environments. Powered by an optimized `aria2c` core and high-performance Rust subsystems, KAROX handles HTTP/HTTPS, FTP, BitTorrent, and magnet links with maximum speed, zero interface lag, and clean aesthetics.

Whether running as a sleek desktop client, a native mobile app, or a headless Docker server running on a NAS, KAROX brings full control over your downloads through advanced queue scheduling, browser extensions, and modular plugins.

---

## ✨ Key Features

### ⚡ Blazing Download Acceleration
- **Multi-Connection Engine**: Splits files into multiple concurrent streams across mirrors and servers via aria2.
- **Dynamic Bandwidth Allocation**: Set global or per-queue download and upload limits on the fly.
- **BitTorrent & Magnet Support**: Built-in DHT, PEX, UPnP/NAT-PMP, and custom tracker management.

### 📋 Intelligent Queue Management (IDM-Style)
- **Context-Aware Controls**: Direct `Start Queue` and `Pause Queue` actions with contextual dropdowns for individual queues (`Main`, `Sync`, custom categories).
- **Automated Scheduling**: Configure queues to run once, daily, or on schedule with automatic post-download actions (shutdown, sleep, quit).
- **One-Click Cleanup**: Dedicated `Delete All Completed` control clears finished queue items without touching underlying files.

### 💾 Dual Staging Modes
- **Direct Mode**: Pre-allocates and writes files straight to your destination folder.
- **Temp-Folder Staging (IDM-Style)**: Downloads and manages chunk assembly in a dedicated temporary staging directory, seamlessly moving the finalized file to its target destination once verified.

### 🎨 Precision-Engineered UI & Theme
- **Zero Clutter**: Deep dark and clean light modes with crisp typography (`Manrope`, `Vazirmatn`, `Inter`).
- **Fully Responsive**: Adaptive action toolbars and fluid container layouts that gracefully scale across screen sizes without awkward horizontal scrollbars.
- **Real-Time Disk & System Metrics**: Live disk space gauges, network speedometers, and engine status indicators built into the bottom status rail.

### 🌐 Universal Browser Integration
- **Companion Extension**: Native Manifest V3 extension for Chrome, Edge, and Firefox with instant single-link and batch interception (up to 2,000 links).
- **Deep Link Handler**: Supports `karox://` protocol and clipboard snooping for instant link capture dialogs.

---

## 📦 Multiplatform Downloads

Official pre-built binaries are published with every release on [GitHub Releases](https://github.com/Karo-02/KAROX/releases):

| Platform | Format / Architecture | Description |
| :--- | :--- | :--- |
| **Windows** | `.exe` (NSIS Installer) / `.zip` (Portable x64) | Full-featured desktop application with auto-update |
| **macOS** | `.dmg` / `.zip` (Apple Silicon ARM64) | Universal macOS desktop app |
| **macOS (Native)** | `.dmg` / `.zip` (Native Flutter/Rust ARM64) | Ultra-lightweight native client |
| **Linux** | `.AppImage` (Universal) / `.deb` (Debian/Ubuntu) | Cross-distribution desktop packages |
| **Linux (Native)** | `.tar.gz` (Native x64) | Portable lightweight native client |
| **Android** | `.apk` (ARM64 & x86_64) | Native mobile client with background downloading |
| **iOS** | `.ipa` (Unsigned) | iOS client ready for AltStore, TrollStore, or TestFlight |
| **Browser Extension**| `.zip` (Chromium / Firefox) | Extension package for Chrome, Edge, Brave, and Firefox |
| **Docker** | `ghcr.io/karo-02/karox-server` | Headless Web/API server for NAS (Synology, fnOS, Unraid) |

---

## 🏗️ Architecture

```mermaid
flowchart TD
    subgraph UI ["User Interfaces"]
        D_UI["Electron Desktop (React 19 + Tailwind CSS v4)"]
        M_UI["Mobile / Native UI (Flutter 3.x)"]
        W_UI["Web Dashboard (NAS / Docker Web Client)"]
        EXT["Browser Extension (Chrome / Edge / Firefox MV3)"]
    end

    subgraph CORE ["Core Runtime & Orchestration"]
        BRIDGE["KAROX Bridge & IPC Protocol"]
        ROUTER["Queue Scheduler & State Machine"]
        PLUGIN["Sandboxed Plugin Hook Runtime"]
    end

    subgraph ENGINE ["Download Engine Subsystem"]
        ARIA["aria2c 1.37.0 Engine Daemon"]
        RUST["karox-core (Rust cdylib / FFI Engine)"]
        FS["Atomic Finalize-FS Staging Pipeline"]
    end

    UI --> BRIDGE
    BRIDGE --> ROUTER
    ROUTER --> PLUGIN
    ROUTER --> ARIA
    ROUTER --> RUST
    RUST --> FS
    ARIA --> FS
```

---

## 🐳 Docker Server (NAS & Headless Deployment)

Run KAROX Server on your NAS, Unraid, TrueNAS, or home server using `compose.yaml`:

```yaml
services:
  karox-server:
    image: ghcr.io/karo-02/karox-server:latest
    container_name: karox-server
    restart: unless-stopped
    ports:
      - "8080:8080"
    environment:
      - PUID=1000
      - PGID=1000
      - KAROX_PUBLIC_URL=http://nas.local:8080
    volumes:
      - ./karox-data:/config
      - /path/to/downloads:/downloads
```

Start the container:

```bash
docker compose pull
docker compose up -d
```

Access the Web UI at `http://your-nas-ip:8080`. Unlock the interface using the operator token generated in `./karox-data/operator-token`.

To approve a browser extension pairing code:
```bash
docker compose exec karox-server karox-admin pairing approve ABCD-EFGH
```

---

## 🛠️ Development & Building from Source

### Prerequisites
- **Node.js**: v22.13.0 or v24+
- **pnpm**: v10+ (`corepack enable pnpm`)
- **Rust**: stable toolchain (`rustup default stable`)
- **Flutter**: 3.x+ (optional, for mobile/native builds)

### 1. Clone & Install Dependencies
```bash
git clone https://github.com/Karo-02/KAROX.git
cd KAROX
pnpm install
```

### 2. Run Desktop App in Development Mode
```bash
pnpm start
```

### 3. Build Production Desktop Packages
```bash
# Build & package Windows NSIS installer & portable
pnpm run build:electron
pnpm run stage:electron
pnpm exec electron-builder --win nsis --x64

# Build browser extension
pnpm run build:extension
```

### 4. Run Tests & Code Quality
```bash
pnpm test
pnpm run lint
```

---

## 🔄 Seamless Migration from Motrix

KAROX is built with full backward compatibility in mind. On its very first run, KAROX automatically detects and migrates your existing Motrix profiles, tasks, and historical configurations without modifying original files. Existing `motrix://` links and browser extensions remain fully operational out of the box.

---

## 🤝 Contributing & Governance

Contributions, bug reports, and suggestions are welcome!

1. Fork the repository
2. Create your feature branch (`git checkout -b feat/my-feature`)
3. Commit your changes using Conventional Commits and DCO sign-off (`git commit -s -m 'feat: add amazing feature'`)
4. Push to the branch (`git push origin feat/my-feature`)
5. Open a Pull Request targeting `main`

Please review our community and legal policies before contributing:
- **[Contributing Guide & DCO 1.1](CONTRIBUTING.md)** — architecture boundaries, quality gates, and contributor sign-off terms
- **[Code of Conduct](CODE_OF_CONDUCT.md)** — community participation standards
- **[Security Policy](SECURITY.md)** — private vulnerability disclosure process
- **[Support Guide](SUPPORT.md)** — troubleshooting channels and issue triage
- **[Changelog](CHANGELOG.md)** — release history and notable updates

---

## 📄 Legal, Copyright & Licenses

- **Copyright Holder & Creator**: **Copyright © 2026-present [Karo](https://github.com/Karo-02)**
- **Application License**: The KAROX desktop application, Node/Web server, shared core/UI, native host, and browser extension are licensed under the **[MIT License](LICENSE)**.
- **Original Native Subsystems (`crates/karox-core`, `apps/karox-flutter`)**: Dual-licensed under **`MIT OR Apache-2.0`** ([MIT License](LICENSE) / [Apache License 2.0](LICENSE-APACHE)) at your option, providing explicit copyright, patent grant, trademark protection, and liability disclaimers.
- **Brand & Trademark Policy**: The `KAROX` name, wordmark, logos, and official package identifiers are governed by **[TRADEMARKS.md](TRADEMARKS.md)**.
- **Legal Notices & Attributions**: Complete attribution and licensing hierarchy are documented in **[NOTICE](NOTICE)**.
- **Upstream Foundation**: Built upon the open-source Motrix project (`Copyright 2018-present Dr_rOot`) and powered by [aria2](https://github.com/aria2/aria2).
- **Third-Party Compliance**: Bundled engines, fonts, brand artwork, Rust crates, and npm runtime notices are inventoried in **[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)** and **`THIRD_PARTY_LICENSES/`**.
