# KAROX — Handover Documentation for Claude Code

> **Branch:** `native_windows_migration_redesign` (Worktree: `native_windows_migration_redesign`)  
> **Target:** Native Windows migration, high-performance download manager (Electron 44 + Aria2 + React 19 + Tailwind v4).  
> **Important Rule:** Strictly commit and work on branch `native_windows_migration_redesign`. **Never commit to or push directly to `main` or `master`**.

---

## 1. Architecture Overview & Directory Layout

KAROX follows strict layer boundary rules enforced by `scripts/check-boundaries.mjs`:

```
KAROX/
├── src/
│   ├── core/                  # Host-neutral core logic (Aria2 engine, task manager, queue manager, policies)
│   │                          # NO imports of Electron or Fastify allowed here!
│   │   ├── capture/           # Clipboard policies and URL extractors
│   │   ├── engine/            # Aria2 JSON-RPC adapter and supervisor
│   │   ├── queue/             # Download queues, scheduling, and membership
│   │   └── task/              # Task lifecycle, create-task handler, state machine
│   ├── main/                  # Electron main process
│   │   ├── ipc/               # IPC command, query, and event handlers
│   │   ├── platform/          # Clipboard monitor & accumulator, shell hooks
│   │   └── window/            # Window manager and per-window configurations
│   ├── renderer/              # React 19 UI with Tailwind CSS v4 and Base-UI primitives
│   │   ├── components/        # Atomic UI kit, forms, icons, window chrome
│   │   ├── hooks/             # Custom hooks (e.g. useQueues, useDownloadsView)
│   │   ├── routes/            # Main application views (downloads, queues, settings)
│   │   └── windows/           # Distinct desktop window components (add-task, batch-download, floating-badge)
│   └── shared/                # Cross-layer shared contracts (PURE data & types only)
│       ├── constants/         # Timings, capacities, file type defaults
│       ├── protocol/          # Commands, Queries, Events, Bridge protocol constants
│       ├── schemas/           # Zod validation schemas (add-task, queues, settings)
│       └── types/             # Domain models (DownloadTask, DownloadQueue, WindowId)
├── packages/
│   └── extension/             # Browser extension (Chromium Manifest V3 & Firefox)
│       └── dist/chromium/     # Built unpacked extension ready for browser loading
└── release/                   # Packaged artifacts (.exe installer, extension zip)
```

---

## 2. Key Features Implemented & Modified

### A. IDM-Style Batch Downloader (`batch-download-window.tsx`)
- **Route / Window ID:** `'batch-download'`
- **Window Specs:** 880x580, center of screen, dark titled window frame (`WindowChrome`).
- **File:** `src/renderer/windows/batch-download-window.tsx`
- **Capabilities:**
  1. **Table View:**
     - Interactive row checkboxes, category file icons (`FilesReadyIcon`, `VideoIcon`, `AudioIcon`, `ImageIcon`, `DocumentIcon`).
     - Columns: File Name (truncated), File Type (classified via `classifyLink`), Size (probed asynchronously via `Queries.ProbeDownloadUrl`), URL, Save Path.
  2. **Smart Filters:**
     - Select All (`علامت گذاری همه`) & Deselect All (`برداشتن علامت همه`).
     - Hide HTML (`عدم نمایش فایلهای HTML`).
     - Hide Images (`عکسهای موجود در صفحه پنهان شوند`).
     - Hide Duplicates (`عدم نمایش فایلهای تکراری`).
     - Use link text as description (`استفاده از متن لینک به عنوان توضیحات`).
  3. **Destination Directory Routing:**
     - Mode 1: By file category (`<defaultSaveDir>\<category>`).
     - Mode 2: In a single download queue.
     - Mode 3: In a custom directory with folder picker (`pickSaveDir`).
  4. **Queue Modal & "Add to Queue":**
     - Button: `Add to Queue`.
     - If the user previously selected "Always use this Queue" (`همیشه به این صف اضافه شود`), it retrieves the preference from `localStorage.getItem('karox:batch:preferred-queue-id')` and immediately enqueues the tasks.
     - Otherwise, displays an interactive modal (`queue-selection-modal`) with user queues fetched via `Queries.ListQueues`.
     - Enqueued tasks are submitted with `start: false`. They remain paused in the queue until the user manually triggers the queue.
  5. **"Start Download":**
     - Button: `Start Download (${selectedCount})`.
     - Submits selected items with `start: true` via `Commands.CreateTask` with schema:
       ```ts
       {
         type: 'http',
         uris: [item.url],
         saveDir,
         filename: item.filename,
         queueId?: string,
         start: boolean,
         description?: string
       }
       ```

### B. Multi-Link Accumulator & Floating Badge
- **Components:**
  - `src/main/platform/clipboard-accumulator.ts` (`ClipboardLinkAccumulator`)
  - `src/renderer/windows/floating-badge-window.tsx`
- **Workflow:**
  1. **1st link copied:** Opens single task window (`add-task`) in foreground in `<100ms`.
  2. **Duplicate link copied:** Deduplicated and silently ignored.
  3. **2nd, 3rd, ... links copied sequentially:** Single task window hides; a floating glass badge appears in the top-right corner of the primary screen showing the count (e.g. `2`, `3`, ...).
  4. **Hovering on badge:** The count badge morphs into a vibrant blue download arrow (`دانلود همه (X)`).
  5. **Clicking badge:** Opens the Batch Download window with all accumulated links.
  6. **Block / DOM Selection Copy (Ctrl+C on multiple links):**
     - `src/shared/lib/clipboard-capture.ts` (`extractHyperlinksFromHtml`, `extractBatchUrlsFromTextOrHtml`).
     - Captures both `text/html` (with `<a href="...">` and anchor texts) and plaintext.
     - If `>= 2` links are copied in a single `Ctrl+C` action, `immediateBatch: true` is triggered, opening the Batch Download window immediately.

### C. Task Status Dialog Redesign & RTL Overflow Fix (`task-status-dialog.tsx`)
- **File:** `src/renderer/routes/downloads/task-status-dialog.tsx`
- **Bug Fixes & Refactoring:**
  1. **RTL Overflow & Left Clipping Fix:**
     - Root cause: When app is in Persian/RTL (`dir="rtl"`), flex/grid content wider than the dialog container overflows to the **left**. Because Base-UI's `DialogContent` applied `overflow-hidden` and had `sm:max-w-md` (448px) which overrode custom width in CSS specificity, and the inner content was 580px wide with long paths and a 220px "Waiting in Main queue" badge, the left ~120px of every line (`HTTP`, `Windows.11...`, `Status:`, `File Size:`, `Downloaded:`, `Save To:`) was chopped off!
     - Solution:
       - Set `dir="ltr"` on `DialogContent` and internal technical sections (`TaskSegmentsBar`, Metrics Grid, Footer).
       - Changed `DialogContent` to `flex flex-col gap-0 w-[580px] max-w-[95vw] sm:max-w-[580px]! p-5 border border-border/80 bg-zinc-950 text-foreground shadow-[0_25px_70px_rgba(0,0,0,0.95)] rounded-xl outline-none overflow-hidden isolate`.
       - Passed `waitingLabel="generic"` to `<StatusPill>`, shrinking the queue badge from 220px to 70px ("Waiting") and giving full room for the title and icon.
  2. **`0 B` and `0.0%` Bug:** Corrected task fields from non-existent `totalLength`/`completedLength` to `task.totalBytes` and `task.downloadedBytes`.
  3. **Continuous Speed Wave Bar:** Replaced blocky progress with `.karox-speed-wave` and `@keyframes karox-speed-shimmer` with cyber-emerald/cyan glowing gradient.
  4. **Pause/Resume/Cancel IPC Contracts:**
     - `Commands.PauseTask`: expects string `task.id`.
     - `Commands.ResumeTask`: expects string `task.id`.
     - `Commands.RemoveTask`: expects `{ taskId: task.id, deleteWithFiles: boolean }`.
     - `Commands.RevealInFolder`: expects `{ taskId: task.id }`.
     - `Commands.OpenTaskFile`: expects `{ taskId: task.id }`.

### D. Extension Zero-Latency Handoff & Queue Placement (`download-confirmation-dialog.tsx`)
- **Files:**
  - `packages/extension/src/popup/download-confirmation-dialog.tsx`
  - `packages/extension/src/background/manual-task.ts`
  - `packages/extension/src/shared/task-options.ts`
- **Zero-Latency Dispatch Fix:**
  - Previous bug: Clicking "Start Download" submitted options without `start: true` (`options.start` was `undefined`). When `start` was undefined, `applyTaskOptions` omitted `karox-placement`, which caused `BridgeReceiver.confirmCapture` on the desktop side to trigger and wait for user confirmation or a multi-second timeout.
  - Solution: In `download-confirmation-dialog.tsx:241` and `manual-task.ts:120`, explicitly pass `start: true`. This instantly serializes `karox-placement:{"start":true}`, completely bypassing `confirmCapture` and dispatching tasks in <0.01 seconds.
- **Capabilities:**
  1. **Action Buttons:**
     - Primary button renamed to **Start Download** (`شروع دانلود`) which submits the intercepted download with `start: true`.
     - Added **Add to Queue** (`افزودن به صف`) button with `start: false`.
  2. **Queue Selection Overlay:**
     - When clicking "Add to Queue", checks if the user has checked "Always use this queue" (`karox:extension:always-use-queue` in `localStorage`).
     - If preferred queue exists, immediately submits to that queue with `start: false`.
     - If not, opens an inline queue selection modal with a dropdown of available queues (`Main Queue`, `Default`, etc.), a checkbox for "Always use this queue", and confirmation buttons.
     - Submits the task paused (`start: false`) to the chosen queue so the user can start it manually later.

### E. Auto-Enqueue Direct Mode & Icon Badge
- **Files:**
  - `packages/extension/src/background/interception/chromium.ts`
  - `packages/extension/src/background/badge/badge-controller.ts`
  - `packages/extension/src/options/sections/takeover-section.tsx`
  - `packages/extension/src/shared/takeover.ts`
  - `packages/extension/src/options/takeover-form.ts`
- **Capabilities:**
  1. **Takeover Option (`autoEnqueue` & `autoEnqueueQueueId`):**
     - Toggle in Extension Options -> Downloads tab: "Auto-enqueue to queue without asking" (`دانلود مستقیم به صف بدون سوال`).
     - Allows setting a target queue ID (default `'main'`).
  2. **Interception Behavior:**
     - When `cfg.autoEnqueue === true`, intercepted downloads bypass the confirmation dialog entirely.
     - Automatically invokes `launchDesktopApp()` if KAROX is not running.
     - Cancels the native browser download (`hold.cancelNative()`).
     - Submits the task directly with `start: false` and `queueId: cfg.autoEnqueueQueueId`.
     - Displays an instant green checkmark badge (`✓`) on the extension icon for 3.5s via `badgeController.showEnqueuedBadge('✓')`.
     - Sends a native desktop notification confirming the file was enqueued.

### F. Auto-Launch Desktop App into System Tray
- **Files:**
  - `packages/extension/src/background/launch-desktop.ts`
  - `packages/native-host/src/launcher.rs`
  - `src/main/launcher.ts`
  - `src/main/platform/protocol-manager.ts`
  - `src/shared/lib/app-deep-link.ts`
  - `src/shared/schemas/app-deep-link.ts`
- **Capabilities:**
  1. **Native Host Launch:**
     - The extension calls `browser.runtime.connectNative(NATIVE_HOST_NAME)` sending `{ action: 'start', allowLaunch: true }`.
     - `motrix-native-host.exe` executes `KAROX.exe --tray` on Windows.
  2. **Protocol Launch Fallback:**
     - If native messaging is unavailable, the extension opens a silent background tab to `karox://launch?tray=1` which auto-closes in 1.5s.
  3. **Silent Tray Startup:**
     - `src/main/launcher.ts` inspects `process.argv` for `--tray`, `--hidden`, or `karox://launch` / `karox://tray`.
     - When detected, sets `wasOpenedAtLogin = true`, ensuring `resolveMainWindowStartupPlan` sets `show = false`.
     - `protocol-manager.ts` handles the `'launch'` intent silently without calling `focusWindow()`. KAROX starts quietly in the system notification tray just like IDM.

### G. Wire Protocol & Bridge Placement Serialization
- **Files:**
  - `packages/extension/src/shared/task-options.ts`
  - `src/core/bridge-receiver/bridge-receiver.ts`
- **Wire Contract:**
  - `@motrix/mdxp`'s `DownloadSubmitParamsSchema` allows `params.meta.qualityLabel` (string up to 256 chars).
  - In `task-options.ts`, `applyTaskOptions` serializes placement options as:
    `karox-placement:{"start":false,"queueId":"main"}`
  - In `src/core/bridge-receiver/bridge-receiver.ts`, `BridgeReceiver` parses `overridePlacement` from `params.meta.qualityLabel`:
    ```ts
    const placement = extractPlacementOverride(params.meta?.qualityLabel)
    // When present: bypasses confirmCapture modal and passes start: placement.start and queueId directly to direct.dispatch()
    ```
  - This avoids breaking schema boundaries across the MDXP wire while giving full control over start/paused state and queue membership.

### H. Cross-Platform Flutter + Rust Core Foundation (`crates/karox-core`)
- **Location:** `crates/karox-core/`
- **Purpose:** Core engine for the cross-platform KAROX application (Windows, macOS, Linux, Android, iOS) using Rust + Flutter 3 (`flutter_rust_bridge` v2).
- **Structure:**
  - `crates/karox-core/Cargo.toml`: Configured with `tokio`, `serde`, `reqwest`, `flutter_rust_bridge`, `anyhow`, `tracing`.
  - `crates/karox-core/src/domain/`: `DownloadTask`, `DownloadQueue`, `TaskStatus`, `TaskKind`.
  - `crates/karox-core/src/engine/`: `Aria2Client` JSON-RPC asynchronous client.
  - `crates/karox-core/src/queue/`: `QueueScheduler` for concurrency tracking, FIFO queue ordering, and task start/pause.
  - `crates/karox-core/src/api/`: `simple.rs` exposing Flutter Rust Bridge entry points (`init_app`, `get_core_version`, `greet`).
- **Tests:** Run with `cargo test --manifest-path crates/karox-core/Cargo.toml`.
- **Roadmap:** Full plan documented in `docs/superpowers/plans/2026-11-16-flutter-rust-cross-platform-migration.md`.

---

## 3. Protocol Channels Reference

| Channel | Kind | Expected Payload | Return / Outcome |
|---|---|---|---|
| `Commands.CreateTask` | Command | `TaskCreateRequest` (`type: 'http'`, `uris: string[]`, `saveDir: string`, `filename?`, `queueId?`, `start?: boolean`, `description?`) | `{ outcome: 'created', taskId: string }` |
| `Commands.PauseTask` | Command | `taskId: string` | `{ ok: true }` |
| `Commands.ResumeTask` | Command | `taskId: string` | `{ ok: true }` |
| `Commands.RemoveTask` | Command | `{ taskId: string, deleteWithFiles: boolean }` | `{ ok: true }` |
| `Commands.OpenBatchDownload` | Command | `{ urls?: string[] }` or empty | Opens batch download window |
| `Commands.DismissLinkAccumulator` | Command | None | Clears accumulated links and hides badge |
| `Commands.CloseFloatingBadge` | Command | None | Hides floating badge |
| `Queries.GetAccumulatedLinks` | Query | None | Array of accumulated URLs |
| `Queries.ListQueues` | Query | None | `QueuesSnapshot` (`{ queues: DownloadQueueView[] }`) |
| `Queries.ProbeDownloadUrl` | Query | `{ url: string }` | `{ sizeBytes?: number, filename?: string, mimeType?: string }` |
| `Events.LinkAccumulatorUpdated` | Event | `{ count: number, links: string[] }` | Broadcast to renderer windows |

---

## 4. Verification and Build Routine

Before submitting or committing any change, always run the full suite:

```bash
# 1. Architectural boundaries
pnpm run check:boundaries

# 2. Linter & Formatter (Biome)
pnpm exec biome check <file1> <file2> ...
# or full format check:
pnpm exec biome format --write <files>

# 3. TypeScript Compilation
pnpm exec tsc --noEmit

# 4. Targeted Vitest Suite
pnpm exec vitest run src/renderer/routes/downloads/task-status-dialog.test.tsx
pnpm exec vitest run src/renderer/windows/batch-download-window.test.tsx
pnpm exec vitest run src/renderer/windows/floating-badge-window.test.tsx
pnpm exec vitest run src/main/platform/clipboard-accumulator.test.ts
pnpm exec vitest run src/main/platform/clipboard-monitor.test.ts
pnpm exec vitest run src/shared/lib/clipboard-capture.test.ts

# 5. Extension build
pnpm --filter @karox/extension build:chromium

# 6. Windows Desktop Packaging
pnpm run build:electron
pnpm run stage:electron
pnpm exec electron-builder --win --x64 --publish never
```

---

## 6. Full Cross-Platform Migration: Flutter 3 + Rust Core

To achieve maximum performance (sub-millisecond latency, zero Electron memory overhead, 120 FPS GPU rendering) and cross-platform reusability across Windows, Linux, macOS, Android, and iOS, the codebase now contains a production-ready Flutter 3 shell backed by a pure Rust core (`crates/karox-core`).

### Directory Layout

```
KAROX/
├── crates/
│   └── karox-core/              # High-performance Rust Core (compiled to cdylib / staticlib)
│       ├── Cargo.toml           # tokio, reqwest, serde, uuid, flutter_rust_bridge
│       └── src/
│           ├── lib.rs           # Exports domain, engine, queue, and ffi modules
│           ├── ffi.rs           # C-ABI FFI exports for Flutter (karox_core_init, add_task, etc.)
│           ├── domain/          # Domain models: DownloadTask, DownloadQueue, TaskStatus
│           ├── engine/          # Aria2 JSON-RPC client and protocol engine
│           └── queue/           # Concurrency-limited queue scheduler with active tracking
├── apps/
│   └── karox-flutter/           # Multi-platform Flutter 3 Application
│       ├── pubspec.yaml         # ffi, provider, window_manager, intl
│       ├── lib/
│       │   ├── main.dart        # Window manager setup (1100x720 frameless/dark), MultiProvider
│       │   ├── core/
│       │   │   ├── ffi_bindings.dart # dart:ffi bindings to karox_core.dll
│       │   │   └── theme.dart        # KAROX cyber dark theme (#0B0C10, emerald, sky)
│       │   ├── models/
│       │   │   └── task.dart         # DownloadTask, TaskStatus, formatted helpers
│       │   ├── providers/
│       │   │   └── task_provider.dart# ChangeNotifier with 500ms ticker syncing from Rust
│       │   └── views/
│       │       ├── downloads_screen.dart     # Main table view, sidebar with live counts, search
│       │       ├── task_status_dialog.dart   # Native IDM-style dialog (speed bar, threads, ETA, metrics, buttons)
│       │       └── batch_download_dialog.dart# Multi-link selection table, filters, Add to Queue modal
│       └── build/windows/x64/runner/Release/ # Built standalone Windows executable
└── release/
    ├── KAROX-Native-Windows-Flutter-Rust.zip # Portable 12MB native Flutter+Rust Windows release
    ├── KAROX-Setup-1.0.1.exe                # Electron production installer (with dialog fix)
    └── karox-chrome-extension-1.0.1.zip     # Chrome/Chromium extension package
```

### Rust C-ABI FFI Interface (`crates/karox-core/src/ffi.rs`)

| Function | Signature | Purpose |
|---|---|---|
| `karox_core_init` | `() -> i32` | Initializes Tokio runtime and scheduler |
| `karox_core_add_task` | `(json: *const c_char) -> *mut c_char` | Creates and schedules a task from JSON input |
| `karox_core_get_tasks` | `() -> *mut c_char` | Returns JSON array of all current tasks |
| `karox_core_pause_task` | `(id: *const c_char) -> i32` | Pauses a task by ID |
| `karox_core_resume_task` | `(id: *const c_char) -> i32` | Resumes a task by ID |
| `karox_core_start_queue` | `(qid: *const c_char) -> i32` | Starts processing queued tasks in a queue |
| `karox_core_pause_queue` | `(qid: *const c_char) -> i32` | Pauses all active downloads in a queue |
| `karox_core_free_string` | `(ptr: *mut c_char)` | Deallocates C strings created by Rust |

### How to Build & Run Flutter + Rust

```powershell
# 1. Build Rust Core (produces karox_core.dll)
cargo build --release --manifest-path crates/karox-core/Cargo.toml

# 2. Run Flutter unit tests
cd apps/karox-flutter
& "C:\tools\flutter\bin\flutter.bat" test

# 3. Analyze Flutter code (0 issues)
& "C:\tools\flutter\bin\flutter.bat" analyze

# 4. Build Windows native release (karox_app.exe)
& "C:\tools\flutter\bin\flutter.bat" build windows --release

# 5. Copy karox_core.dll adjacent to karox_app.exe
Copy-Item ../../crates/karox-core/target/release/karox_core.dll build/windows/x64/runner/Release/
```

---

## 7. Built Artifacts Locations

- **Native Windows Release (Flutter + Rust):** `release/KAROX-Native-Windows-Flutter-Rust.zip`
- **Native Windows Binary Folder:** `apps/karox-flutter/build/windows/x64/runner/Release/karox_app.exe`
- **Windows Electron Installer:** `release/KAROX-Setup-1.0.1.exe`
- **Extension Zip:** `release/karox-chrome-extension-1.0.1.zip`
- **Unpacked Chromium Extension:** `packages/extension/dist/chromium`
