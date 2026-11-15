# Clipboard Speed, Multi-Link Accumulator & IDM-Style Batch Downloader Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

## Overview
This plan implements:
1. **Redesign of TaskStatusDialog & TaskSegmentsBar**: Fix zero-byte/zero-percentage bug (`totalBytes` and `downloadedBytes`), eliminate background text transparency bleed, and replace jerky blocks with a smooth, continuous, animated speed-wave progress bar (IDM-style with modern KAROX aesthetics).
2. **Sub-200ms Clipboard Capture Speed**: Lower polling interval to 150ms and keep the dialog prewarmed in memory (`closeBehavior: 'hide'`), achieving <100ms response time.
3. **Multi-Link Accumulator & Floating Badge**: Single link copy opens single pinned prompt; duplicate copy ignored; 2nd+ copy switches to multi-mode, hides single prompt, and shows a top-right floating badge with link counter. Hovering over the badge turns the icon into a blue download icon; clicking opens the batch downloader.
4. **IDM-Style Multi-Link Selection Window (دانلود همه لینکها توسط KAROX)**: Complete table with checkboxes, file icons, types, sizes, URLs, save paths, filter checkboxes (Hide HTML, Hide Images, Hide Duplicates, Link text as description), destination options (by file type, single queue, or custom directory), and OK / Cancel actions.

---

## Proposed Changes

### 1. Task Status Dialog & Continuous Speed Bar
- `src/renderer/routes/downloads/task-status-dialog.tsx`:
  - Fix `task.totalLength` -> `task.totalBytes`, `task.completedLength` -> `task.downloadedBytes`.
  - Replace translucent backdrop with opaque solid dark card (`bg-[#121316] border border-border/80 shadow-2xl`) and proper dark overlay.
  - Fix title layout and padding to avoid overlapping the status pill or close button.
- `src/renderer/routes/downloads/task-segments-bar.tsx`:
  - Fix byte fields (`totalBytes` and `downloadedBytes`).
  - Introduce primary continuous progress bar: thick, glowing gradient (`emerald-500` to `cyan-400`) with active speed wave shimmer.
  - Include bold percentage and downloaded / total size text.
  - Secondary mini-threads bar below.
- `src/renderer/routes/downloads/task-status-dialog.test.tsx`:
  - Fix test fixtures to assert on `totalBytes` and `downloadedBytes`.

### 2. Clipboard Monitor & Window Prewarming
- `src/shared/constants/capture.ts`: Add `CLIPBOARD_POLL_MS_DESKTOP = 150`.
- `src/main/platform/clipboard-monitor.ts`:
  - Accept `pollMs` (defaulting to desktop fast interval 150ms).
  - Allow subsequent distinct copies when an add-task or accumulator session is active.
- `src/main/window/window-configs.ts`:
  - Update `'add-task'` to `closeBehavior: 'hide'` to preserve renderer DOM and eliminate reload delay.
  - Add `'batch-download'` config (880x580, center, resizable, title: 'Download All Links').
  - Add `'floating-badge'` config (130x44, top-right, frameless, transparent, alwaysOnTop).
- `src/shared/types/window.ts`:
  - Add `'batch-download'` and `'floating-badge'` to `WindowId` and `WindowRoutes`.

### 3. Clipboard Link Accumulator & Floating Badge
- `src/main/platform/clipboard-accumulator.ts`:
  - Manages copied links: deduplicates, tracks count, toggles between single and multi mode.
  - Controls single `add-task` window, floating badge, and batch-download window.
- `src/renderer/windows/floating-badge-window.tsx`:
  - Sleek top-right glass pill displaying link count.
  - On hover: icon transforms to glowing blue download arrow.
  - On click: triggers IPC to open `batch-download` window.

### 4. IDM Multi-Link Selection Window
- `src/renderer/windows/batch-download-window.tsx`:
  - Top status box with probe progress ("میتوانید صبر کنید تا KAROX نوع فایل‌ها را بررسی کند...").
  - Table: Select all checkbox, File Name + Extension Icon, File Type, Size, URL, Destination.
  - Filters: Select All, Deselect All, Hide HTML, Hide Images, Hide Duplicates, Link text as description.
  - Destination: By file type, Single queue, or Custom directory.
  - Footer: "تأیید" (OK) & "انصراف" (Cancel).
- `src/renderer/index.tsx`: Register `batch-download` and `floating-badge` window renderers.

---

## Tasks

- [ ] **Task 1: Redesign TaskStatusDialog & TaskSegmentsBar**
  - [ ] Fix `totalBytes` and `downloadedBytes` property access in `task-status-dialog.tsx` and `task-segments-bar.tsx`.
  - [ ] Update `task-status-dialog.tsx` with solid opaque background, improved header spacing, and clean metadata grid.
  - [ ] Implement smooth continuous speed-wave progress bar in `task-segments-bar.tsx`.
  - [ ] Update and verify `task-status-dialog.test.tsx`.

- [ ] **Task 2: Sub-200ms Clipboard Optimization & Window Management**
  - [ ] Set fast clipboard polling (150ms) in `src/shared/constants/capture.ts` and `src/main/platform/clipboard-monitor.ts`.
  - [ ] Register `'batch-download'` and `'floating-badge'` in `src/shared/types/window.ts` and `src/main/window/window-configs.ts`.
  - [ ] Change `'add-task'` close behavior to keep-warm/hide in `src/main/window/window-configs.ts`.
  - [ ] Verify window prewarm and fast response tests.

- [ ] **Task 3: Multi-Link Accumulator & Floating Badge Window**
  - [ ] Implement `ClipboardLinkAccumulator` in `src/main/platform/clipboard-accumulator.ts`.
  - [ ] Implement `FloatingBadgeWindow` in `src/renderer/windows/floating-badge-window.tsx`.
  - [ ] Wire IPC channels for accumulator updates and click-to-open batch downloader.

- [ ] **Task 4: IDM-Style Batch Downloader Window**
  - [ ] Implement `BatchDownloadWindow` in `src/renderer/windows/batch-download-window.tsx` with table, filters, destination groups, and probe status.
  - [ ] Connect `BatchDownloadWindow` with `LinkBatchService` and `Commands.ResolveLinkBatch`.
  - [ ] Register `batch-download` and `floating-badge` routes in `src/renderer/index.tsx`.
  - [ ] Add unit tests for batch download interactions and filters.

- [ ] **Task 5: Quality Gate, Verification, Build & Installer Packaging**
  - [ ] Run `pnpm run check:boundaries`, `pnpm run lint`, and `pnpm exec tsc --noEmit`.
  - [ ] Run `pnpm exec vitest run`.
  - [ ] Build Electron production distribution and package Windows installer (`.exe`).
  - [ ] Build and verify Chrome extension packages.
