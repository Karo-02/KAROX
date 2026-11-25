# KAROX Cross-Platform Migration: Flutter + Rust Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Completely eliminate Electron and rebuild KAROX as a high-performance, ultra-lightweight, 5-platform download manager (Windows, macOS, Linux, Android, iOS) using a **Rust Core Engine** (`crates/karox-core`) and a **Flutter 3.29+ Hardware-Accelerated UI** (`apps/karox-flutter`) connected via zero-copy `flutter_rust_bridge` (v2).

**Architecture:**
- **Core Engine (Rust):** Single shared codebase for multi-threaded chunked downloads, Aria2 JSON-RPC supervisor / embedded downloader, SQLite persistence, queue scheduler, OS clipboard listeners, and local IPC server for browser extension native messaging.
- **UI Client (Flutter + Impeller):** Single reactive Dart codebase running at native 120 FPS on all 5 platforms. Desktop shell features custom frameless glass windows (Mica/Acrylic on Windows), system tray, instant pre-warmed add-task popups (<30ms), and IDM-style batch downloading. Mobile client features Material 3/Cupertino adaptive navigation and native background download services.
- **IPC / FFI Bridge:** `flutter_rust_bridge` v2 generates zero-cost C-ABI bindings, compiling Rust into a native dynamic library (`karox_core.dll` / `.dylib` / `.so`) loaded directly into the Flutter process with zero network serialization overhead.

**Tech Stack:**
- **Core:** Rust (2024 edition), `tokio`, `flutter_rust_bridge` v2, `rusqlite`, `serde`, `aria2` JSON-RPC / `reqwest`, `notify-rust`, `arboard` / `windows-rs`.
- **UI:** Flutter 3.29+, Dart 3.7+, `flutter_riverpod`, `window_manager`, `tray_manager`, `screen_retriever`, `bitsdojo_window`, `path_provider`, `flutter_local_notifications`.
- **Browser Extension:** Existing Chrome/Firefox MV3 extension (`packages/extension`) connected via `packages/native-host` (Rust) over local named pipe / Unix domain socket.

**Spec & References:**
- Wire protocol: `docs/bridge-pairing-protocol.md`
- Handover context: `CLAUDE_HANDOVER.md`
- Design requirements: IDM-style speed wave dialog, instant clipboard multi-link accumulator, batch downloader window, and queue scheduler.

---

## Global Constraints

- Work strictly on branch `native_windows_migration_redesign` (never touch `main` or `master`).
- Memory footprint target: Desktop Idle RAM ≤ 35MB; Cold start latency ≤ 60ms.
- Full protocol parity: Browser extension must communicate seamlessly with zero protocol breakage.
- Zero-copy progress streaming: Real-time download progress (transfer rates, bytes, chunk maps) streamed directly from Tokio workers to Flutter Riverpod providers via Dart native ports without JSON serialization lag.

---

## Review Focus

1. **Cold Startup & Add-Task Latency:** Clicking a link or copying a URL must bring up the add-task popup in <30ms on Windows without spinning up web runtimes.
2. **Background Download Reliability (Mobile):** Android WorkManager/ForegroundService and iOS URLSession background transfers must persist downloads when the app is backgrounded.
3. **Multi-Threaded Disk I/O:** Rust chunked file assembler must use pre-allocated sparse files (`SetFileValidData` / `fallocate`) to prevent UI micro-stutters when downloading multi-gigabyte files.
4. **Clipboard Hook Efficiency:** Windows clipboard monitoring must use event-driven `AddClipboardFormatListener` (zero CPU polling) rather than timer loops.
5. **Deduplication & Queue Scheduling:** Tasks added to queues must remain strictly paused until the queue scheduler fires according to user rules.

---

## Monorepo Directory Layout

```
KAROX/
├── Cargo.toml                       # Cargo workspace root
├── crates/
│   ├── karox-core/                  # Pure Rust Core (host-neutral engine)
│   │   ├── src/
│   │   │   ├── api/                 # flutter_rust_bridge exposed interface
│   │   │   ├── engine/              # Aria2 process supervisor & HTTP/Torrent client
│   │   │   ├── queue/               # Download queues, priorities, bandwidth limiter
│   │   │   ├── storage/             # SQLite database (rusqlite) & migrations
│   │   │   ├── platform/            # Clipboard listener, system tray, single instance
│   │   │   └── bridge/              # Local named pipe / domain socket server for extension
│   │   └── Cargo.toml
│   └── karox-native-host/           # Browser Extension Native Messaging Host
│       └── Cargo.toml               # Relocated from packages/native-host
├── apps/
│   └── karox-flutter/               # Flutter Multiplatform Client
│       ├── lib/
│       │   ├── src/
│       │   │   ├── rust/            # flutter_rust_bridge generated Dart bindings
│       │   │   ├── core/            # Riverpod providers, router, app theme
│       │   │   ├── desktop/         # Frameless window chrome, system tray, floating badge
│       │   │   ├── features/
│       │   │   │   ├── downloads/   # Downloads list, speed wave status dialog
│       │   │   │   ├── batch/       # IDM-style batch downloader window
│       │   │   │   ├── queues/      # Queue organizer and scheduler
│       │   │   │   └── settings/    # Settings & extension pairing
│       │   │   └── mobile/          # Responsive mobile scaffolds (Android/iOS)
│       │   └── main.dart
│       ├── pubspec.yaml
│       └── windows/ linux/ macos/ android/ ios/
├── packages/
│   └── extension/                   # Chrome / Firefox extension (existing MV3)
└── release/                         # Multiplatform build outputs (.exe, .dmg, .apk, .zip)
```

---

## Phased Implementation Tasks

### Phase 1: Rust Core Architecture (`crates/karox-core`)

#### Task 1: Scaffolding Rust Core & SQLite Persistence
**Files:**
- Create: `crates/karox-core/Cargo.toml`
- Create: `crates/karox-core/src/lib.rs`
- Create: `crates/karox-core/src/storage/schema.sql`
- Create: `crates/karox-core/src/storage/database.rs`
- Create: `crates/karox-core/src/storage/models.rs`
- Test: `crates/karox-core/tests/storage_test.rs`

- [ ] **Step 1: Write failing integration test for database migrations and task CRUD**
- [ ] **Step 2: Implement SQLite schema (tasks, queues, scheduler_rules, settings)**
- [ ] **Step 3: Implement repository methods for inserting, updating, querying, and filtering tasks**
- [ ] **Step 4: Verify test passes: `cargo test -p karox-core storage_test`**

#### Task 2: Aria2 Supervisor & Chunked Download Engine
**Files:**
- Create: `crates/karox-core/src/engine/supervisor.rs`
- Create: `crates/karox-core/src/engine/aria2_rpc.rs`
- Create: `crates/karox-core/src/engine/task_driver.rs`
- Test: `crates/karox-core/tests/engine_test.rs`

- [ ] **Step 1: Write failing test for spawning aria2c daemon and authenticating JSON-RPC**
- [ ] **Step 2: Implement asynchronous JSON-RPC client over WebSocket/TCP with automatic reconnection**
- [ ] **Step 3: Implement real-time status polling (speed, progress, connections) with Tokio broadcast channels**
- [ ] **Step 4: Verify test passes: `cargo test -p karox-core engine_test`**

#### Task 3: Queue Management & Scheduling Engine
**Files:**
- Create: `crates/karox-core/src/queue/manager.rs`
- Create: `crates/karox-core/src/queue/scheduler.rs`
- Test: `crates/karox-core/tests/queue_test.rs`

- [ ] **Step 1: Write failing test for queue concurrency limits and sequential scheduling**
- [ ] **Step 2: Implement queue coordinator enforcing `max_concurrent_tasks` and priority ordering**
- [ ] **Step 3: Implement cron/timer-based automatic start and stop rules**
- [ ] **Step 4: Verify test passes: `cargo test -p karox-core queue_test`**

#### Task 4: Native OS Services & Windows Clipboard Listener
**Files:**
- Create: `crates/karox-core/src/platform/clipboard.rs`
- Create: `crates/karox-core/src/platform/single_instance.rs`
- Create: `crates/karox-core/src/platform/windows.rs`
- Test: `crates/karox-core/tests/clipboard_test.rs`

- [ ] **Step 1: Implement event-driven clipboard monitoring (`AddClipboardFormatListener` on Windows)**
- [ ] **Step 2: Implement URL extractor filtering text and HTML `<a href>` tags for multi-link detection**
- [ ] **Step 3: Implement named mutex / single-instance lock forwarding arguments to the primary process**
- [ ] **Step 4: Verify unit tests pass**

#### Task 5: Extension Bridge Server (`karox-bridge`)
**Files:**
- Create: `crates/karox-core/src/bridge/server.rs`
- Create: `crates/karox-core/src/bridge/protocol.rs`
- Modify: `crates/karox-native-host/src/main.rs`
- Test: `crates/karox-core/tests/bridge_test.rs`

- [ ] **Step 1: Write test for IPC handshake between Native Messaging Host and Core Bridge Server**
- [ ] **Step 2: Implement Named Pipe (`\\.\pipe\karox-bridge` on Windows) and Unix Domain Socket**
- [ ] **Step 3: Support `karox-placement` metadata parsing for direct queue insertion and paused state**
- [ ] **Step 4: Verify bridge end-to-end communication with mock native messaging frames**

---

### Phase 2: FFI Layer & Flutter Client Foundation

#### Task 6: `flutter_rust_bridge` v2 Integration & Codegen
**Files:**
- Create: `crates/karox-core/src/api/task_api.rs`
- Create: `crates/karox-core/src/api/queue_api.rs`
- Create: `crates/karox-core/src/api/settings_api.rs`
- Create: `apps/karox-flutter/pubspec.yaml`
- Create: `apps/karox-flutter/lib/src/rust/` (generated)

- [ ] **Step 1: Define Rust API methods returning Dart futures and Dart streams**
- [ ] **Step 2: Run `flutter_rust_bridge_codegen generate` to generate glue code and Dart bindings**
- [ ] **Step 3: Implement basic Flutter bootstrap initializing Rust runtime (`RustLib.init()`)**
- [ ] **Step 4: Verify Dart test calling Rust Core version query succeeds**

#### Task 7: Desktop Window Chrome, Mica Effect & System Tray
**Files:**
- Create: `apps/karox-flutter/lib/src/desktop/window_chrome.dart`
- Create: `apps/karox-flutter/lib/src/desktop/tray_controller.dart`
- Create: `apps/karox-flutter/lib/src/desktop/floating_badge.dart`
- Modify: `apps/karox-flutter/windows/runner/main.cpp`

- [ ] **Step 1: Configure Windows runner with Mica / Acrylic background transparency**
- [ ] **Step 2: Implement custom dark window titlebar with minimize, maximize, and close controls**
- [ ] **Step 3: Implement System Tray menu (Show/Hide, Pause All, Resume All, Exit)**
- [ ] **Step 4: Implement floating count badge for accumulated multi-copied links**

---

### Phase 3: Core UI Features & IDM Experience (Desktop)

#### Task 8: Downloads Dashboard & Virtualized List
**Files:**
- Create: `apps/karox-flutter/lib/src/features/downloads/downloads_page.dart`
- Create: `apps/karox-flutter/lib/src/features/downloads/widgets/task_tile.dart`
- Create: `apps/karox-flutter/lib/src/features/downloads/providers/downloads_provider.dart`

- [ ] **Step 1: Implement high-performance virtualized list builder handling 10,000+ items smoothly**
- [ ] **Step 2: Connect real-time progress stream from Rust core (`Stream<TaskProgress>`) to Riverpod**
- [ ] **Step 3: Add right-click context menu (Open, Open Folder, Copy Link, Pause, Resume, Delete)**

#### Task 9: Task Status Dialog with Speed Wave Shimmer
**Files:**
- Create: `apps/karox-flutter/lib/src/features/downloads/widgets/task_status_dialog.dart`
- Create: `apps/karox-flutter/lib/src/features/downloads/widgets/speed_wave_painter.dart`

- [ ] **Step 1: Design opaque dark glass dialog matching KAROX cyber-dark styling**
- [ ] **Step 2: Implement CustomPainter for glowing emerald/cyan animated speed shimmer bar**
- [ ] **Step 3: Bind action buttons (Resume, Pause, Cancel, Open Folder) to Rust API**

#### Task 10: IDM-Style Batch Downloader Window
**Files:**
- Create: `apps/karox-flutter/lib/src/features/batch/batch_download_window.dart`
- Create: `apps/karox-flutter/lib/src/features/batch/widgets/batch_links_table.dart`
- Create: `apps/karox-flutter/lib/src/features/batch/widgets/queue_selection_sheet.dart`

- [ ] **Step 1: Implement data table displaying Name, File Type, Size, URL, and Target Save Path**
- [ ] **Step 2: Implement smart checkboxes: Select All, Hide HTML, Hide Images, Hide Duplicates**
- [ ] **Step 3: Implement destination directory routing (by file category, single folder, or queue)**
- [ ] **Step 4: Implement "Start Download" and "Add to Queue" actions**

#### Task 11: Queue Organizer & Scheduler View
**Files:**
- Create: `apps/karox-flutter/lib/src/features/queues/queues_page.dart`
- Create: `apps/karox-flutter/lib/src/features/queues/widgets/queue_card.dart`
- Create: `apps/karox-flutter/lib/src/features/queues/widgets/scheduler_sheet.dart`

- [ ] **Step 1: Implement queue creation, drag-and-drop task reordering, and priority adjustments**
- [ ] **Step 2: Implement scheduler rules UI (start at specific time, stop after X hours, shutdown PC)**
- [ ] **Step 3: Bind queue start/pause actions to Rust queue coordinator**

---

### Phase 4: Mobile Adaptation (Android & iOS)

#### Task 12: Adaptive Mobile Layout & Navigation
**Files:**
- Create: `apps/karox-flutter/lib/src/mobile/mobile_scaffold.dart`
- Create: `apps/karox-flutter/lib/src/mobile/widgets/bottom_nav.dart`
- Create: `apps/karox-flutter/lib/src/mobile/widgets/mobile_task_tile.dart`

- [ ] **Step 1: Implement adaptive layout switching between desktop sidebar and mobile bottom navigation**
- [ ] **Step 2: Implement swipe-to-pause and swipe-to-delete gestures on mobile lists**
- [ ] **Step 3: Implement bottom-sheet task creation from shared intent / clipboard**

#### Task 13: Background Download Services (Android & iOS)
**Files:**
- Modify: `apps/karox-flutter/android/app/src/main/kotlin/.../DownloadForegroundService.kt`
- Modify: `apps/karox-flutter/ios/Runner/AppDelegate.swift`
- Create: `crates/karox-core/src/platform/mobile.rs`

- [ ] **Step 1: Implement Android Foreground Service showing persistent download notification with progress bar**
- [ ] **Step 2: Implement iOS BackgroundTasks integration for background chunk transfers**
- [ ] **Step 3: Verify app maintains download speeds when switched to background on Android device**

---

### Phase 5: Packaging, CI/CD & Delivery

#### Task 14: Multiplatform Build Pipeline
**Files:**
- Create: `scripts/build-rust-core.ps1`
- Create: `scripts/build-flutter-desktop.ps1`
- Create: `scripts/package-windows-setup.iss` (Inno Setup / NSIS script)

- [ ] **Step 1: Build release DLL `karox_core.dll` with LTO and size optimization**
- [ ] **Step 2: Build Flutter Windows release (`flutter build windows --release`)**
- [ ] **Step 3: Package installer using Inno Setup or NSIS (~35MB total installer)**
- [ ] **Step 4: Verify clean install, desktop shortcuts, native host registry keys, and launch**

---

## Performance Benchmark Goals

| Metric | Electron (Old) | Flutter + Rust (Target) |
|---|---|---|
| **Cold Start Latency** | 1,800 ms | **< 60 ms** |
| **Idle RAM Usage** | 350 - 550 MB | **< 35 MB** |
| **Active Download RAM** | 600+ MB | **< 50 MB** |
| **Frame Rate** | 45-60 FPS (CSS) | **120 FPS Native (Impeller)** |
| **Setup Installer Size** | 130 MB | **~35 MB** |
| **Platform Support** | Desktop only (Electron) | **Windows, macOS, Linux, Android, iOS** |
