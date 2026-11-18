# KAROX Redesign & Native Windows Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign KAROX download manager into a modern, fast IDM-like experience (popup status dialog, instant foreground add-task window), fix extension bugs (double-download, link selection floating mini-button), and establish the Tauri 2 native Windows shell.

**Architecture:** Two-stage implementation: First, resolve the Chrome extension bugs and UI redesign (IDM-style popup dialog, pre-warmed add-task window) directly in the current workspace; Second, introduce the Tauri 2 (Rust + WebView2) native shell with a background sidecar wrapping the host-neutral `src/core/` engine.

**Tech Stack:** React 19, TypeScript 5+, Tailwind CSS 4, shadcn/ui, Tauri 2 (Rust, WebView2, Win32 APIs), Chrome Extension MV3, aria2c, better-sqlite3.

**Spec:** `docs/superpowers/specs/2026-11-15-karox-redesign-and-native-migration-design.md`

## Global Constraints

- Never commit to or modify the `main` branch. All work remains isolated on `native_windows_migration_redesign`.
- `src/core/` must remain host-neutral and never import `electron` or `src/main/`.
- Protocol compatibility for extension bridge (`motrix-bridge`, `MDXP/MBP1`) must be preserved.
- Code style: Follow Biome linter, TypeScript strict types, and existing UI design patterns.

## Review Focus

1. **Double-download prevention:** If a browser download starts and is intercepted, verify `chrome.downloads.cancel()` executes before browser allocates file on disk.
2. **Add-task window focus:** Verify the window is reliably brought to foreground in Windows even when another app is actively focused.
3. **Task Status Dialog multiselect / switching:** Verify selecting a task row or double-clicking opens its status dialog cleanly without disrupting the downloads list virtualizer.
4. **Link selection button boundary:** Verify the floating mini-button only appears when selected text contains valid hyperlinks, and disappears cleanly when clicking outside.
5. **Sidecar communication failover:** Verify that if the core sidecar takes a moment to boot, the UI retries or shows a clear connecting state rather than crashing.

---

### Task 1: Fix Chrome Extension Double-Download Bug

**Files:**
- Modify: `packages/extension/src/background/interception/chromium.ts`
- Modify: `packages/extension/src/background/interception/web-request-early.ts`
- Test: `packages/extension/src/background/__tests__/interception.test.ts`

**Interfaces:**
- Consumes: `chrome.downloads.onDeterminingFilename`, `takeoverConfigStore`
- Produces: Synchronous cancellation of browser download and instant handoff to KAROX

- [ ] **Step 1: Write failing unit test for synchronous download cancellation**

```typescript
// Test that onDeterminingFilename immediately invokes chrome.downloads.cancel
// and suppresses browser download when takeover is enabled
it('cancels browser download immediately when takeover is active', async () => {
  // asserts chrome.downloads.cancel is called with downloadItem.id
})
```

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm --filter @karox/extension test`
Expected: FAIL or missing assertion

- [ ] **Step 3: Implement early cancellation in `chromium.ts` and `web-request-early.ts`**

In `chromium.ts`:
- Call `chrome.downloads.cancel(downloadItem.id)` synchronously as soon as takeover matches, and prevent any fallback browser stream.
- In `web-request-early.ts`: Ensure response blocking headers filter catches typical downloadable file mime-types and returns `{ cancel: true }`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @karox/extension test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/extension/src/background/interception/
git commit -m "fix(extension): prevent browser double-download via instant cancellation"
```

---

### Task 2: Floating Mini-Button for Link Selection in Web Pages

**Files:**
- Create: `packages/extension/src/content/link-selection-button.ts`
- Modify: `packages/extension/src/content/content-runtime.ts`
- Modify: `packages/extension/src/background/context-menu/register.ts`
- Test: `packages/extension/src/content/__tests__/link-selection.test.ts`

**Interfaces:**
- Consumes: DOM Selection events (`selectionchange`, `mouseup`)
- Produces: Floating "Download with KAROX" mini-button near cursor and batch link submission

- [ ] **Step 1: Write test for link selection detector**

```typescript
// Test extracting URLs from DOM selection ranges
it('extracts links from selection range containing anchor tags', () => {
  const links = extractLinksFromSelection(mockSelection);
  expect(links.length).toBeGreaterThan(0);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @karox/extension test`
Expected: FAIL (function not found)

- [ ] **Step 3: Implement `link-selection-button.ts` and integrate with `content-runtime.ts`**

- Create `link-selection-button.ts`:
  - Listen for `mouseup` event on document.
  - If `window.getSelection()` contains `<a>` elements with `href` attributes, create or reposition an unobtrusive floating button near selection.
  - Clicking the button sends a `bg.createManualTask` or `bg.submitBatchLinks` message with all extracted URLs.
  - Clicking elsewhere removes the floating button.
- In `context-menu/register.ts`: Ensure context menu displays "Download with KAROX" for selection containing links.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @karox/extension test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/extension/src/content/ packages/extension/src/background/context-menu/
git commit -m "feat(extension): add floating mini-button and context menu for link selections"
```

---

### Task 3: IDM-Style Task Status Dialog (Replacing Bottom Drawer)

**Files:**
- Create: `src/renderer/routes/downloads/task-status-dialog.tsx`
- Create: `src/renderer/routes/downloads/task-segments-bar.tsx`
- Modify: `src/renderer/routes/downloads/downloads-page.tsx`
- Modify: `src/renderer/routes/downloads/task-row.tsx`
- Test: `src/renderer/routes/downloads/task-status-dialog.test.tsx`

**Interfaces:**
- Consumes: Task state (`useTaskInspectorState`, Task details, piece/segment progress)
- Produces: Standalone floating popup dialog for active/completed downloads with live segments, ETA, speed, and controls (Pause, Resume, Cancel, Open Folder)

- [ ] **Step 1: Write test for `TaskStatusDialog` component**

```typescript
// Test TaskStatusDialog renders file info, segment progress blocks, speed, and action buttons
it('renders task details with segment progress and action buttons', () => {
  render(<TaskStatusDialog task={mockTask} open={true} onOpenChange={vi.fn()} />);
  expect(screen.getByText(mockTask.name)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /pause|resume/i })).toBeInTheDocument();
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm exec vitest run src/renderer/routes/downloads/task-status-dialog.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `TaskSegmentsBar` and `TaskStatusDialog`**

- `task-segments-bar.tsx`:
  - Renders a multi-segment progress bar with animated blocks representing downloading threads/connections (like IDM).
- `task-status-dialog.tsx`:
  - Renders as a modern dialog/popup using standard UI primitives.
  - Displays: File name, file size, downloaded bytes, transfer rate, ETA, status pill, connection count, URL source.
  - Buttons: Pause / Resume, Cancel, Open Folder, Copy URL, Close.
- In `downloads-page.tsx`:
  - Replace the inline bottom `<TaskInspectorDrawer>` with the `<TaskStatusDialog>`.
  - Double-clicking or selecting a task opens the popup dialog instead of sliding the bottom drawer.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run src/renderer/routes/downloads/task-status-dialog.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/renderer/routes/downloads/
git commit -m "feat(ui): replace bottom inspector drawer with IDM-style task status dialog"
```

---

### Task 4: Add-Task Window Pre-Warming & Foreground Focus Guarantee

**Files:**
- Modify: `src/main/add-task-window.ts`
- Modify: `src/main/index.ts`
- Modify: `src/main/clipboard-monitor.ts`
- Test: `tests/main/add-task-window.test.ts`

**Interfaces:**
- Consumes: `showAddTaskWindow` IPC and clipboard events
- Produces: Instant (<50ms) window appearance with guaranteed Windows foreground focus

- [ ] **Step 1: Write test for pre-warmed window behavior**

```typescript
// Test that showAddTaskWindow reuses pre-warmed window rather than creating a new window on each call
it('shows and focuses pre-warmed window on showAddTaskWindow request', () => {
  // verify window.show() and focus() are called immediately
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm test tests/main/add-task-window.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement pre-warming and foreground enforcement**

- In `add-task-window.ts`:
  - Initialize a hidden `addTaskWindow` upon app launch.
  - When `showAddTaskWindow(options)` is called:
    - Send hydrated options via IPC to the already-rendered window.
    - Call `win.setAlwaysOnTop(true, 'screen-saver')` then `win.show()`, `win.focus()`.
    - Clear `alwaysOnTop` after a 200ms tick so the user can interact naturally.
    - When the user closes the window, intercept `close` event and `win.hide()` instead of destroying it (for instant subsequent reuse).

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test tests/main/add-task-window.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/main/add-task-window.ts src/main/index.ts src/main/clipboard-monitor.ts
git commit -m "perf(main): pre-warm add-task window and guarantee foreground focus"
```

---

### Task 5: Tauri 2 Project Scaffolding & Native Windows Configuration

**Files:**
- Create: `src-tauri/Cargo.toml`
- Create: `src-tauri/tauri.conf.json`
- Create: `src-tauri/src/main.rs`
- Create: `src-tauri/src/lib.rs`
- Modify: `package.json`
- Test: `cargo check` inside `src-tauri`

**Interfaces:**
- Consumes: Tauri 2 CLI & Cargo
- Produces: Compilable Rust Windows binary hosting WebView2

- [ ] **Step 1: Configure `src-tauri/Cargo.toml` with Windows dependencies**

Add `tauri = "2"`, `tauri-plugin-shell`, `windows` crates for native Windows integration.

- [ ] **Step 2: Configure `src-tauri/tauri.conf.json`**

Set application identifier `app.karox.desktop`, window settings (Mica/Acrylic background, minimum sizes, titlebar style), and devUrl pointing to Vite dev server or dist output.

- [ ] **Step 3: Implement `src-tauri/src/lib.rs` and `main.rs`**

Write standard Tauri 2 setup with Windows window builder and runner.

- [ ] **Step 4: Run `cargo check` to verify Rust code compiles**

Run: `cargo check --manifest-path src-tauri/Cargo.toml`
Expected: PASS (Finished dev profile)

- [ ] **Step 5: Commit**

```bash
git add src-tauri/ package.json
git commit -m "feat(tauri): scaffold Tauri 2 native Windows shell"
```

---

### Task 6: Node Core Sidecar & Transport Bridge for Tauri

**Files:**
- Create: `src-tauri/src/sidecar.rs`
- Create: `src/renderer/lib/transport/tauri-transport.ts`
- Modify: `src/renderer/lib/transport/index.ts`
- Test: `src/renderer/lib/transport/tauri-transport.test.ts`

**Interfaces:**
- Consumes: Node core background process (HTTP/WebSocket on localhost)
- Produces: Transparent `RendererTransport` implementation for Tauri WebView2

- [ ] **Step 1: Write test for Tauri transport fallback and command dispatch**

```typescript
it('routes commands via Tauri transport to localhost core server', async () => {
  const transport = new TauriTransport('ws://localhost:16812');
  // verify command execution and event subscription
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm exec vitest run src/renderer/lib/transport/tauri-transport.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `TauriTransport` and Rust sidecar manager**

- In `src/renderer/lib/transport/tauri-transport.ts`:
  - Implement `RendererTransport` interface using Tauri's WebSocket/HTTP client or direct bridge protocol.
- In `src-tauri/src/sidecar.rs`:
  - Spawns the Node.js/aria2c engine sidecar process on startup and ensures graceful termination on exit.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run src/renderer/lib/transport/tauri-transport.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/sidecar.rs src/renderer/lib/transport/
git commit -m "feat(tauri): implement core sidecar management and transport bridge"
```

---

### Task 7: Native Windows Clipboard Hook & System Tray in Rust

**Files:**
- Create: `src-tauri/src/clipboard.rs`
- Create: `src-tauri/src/tray.rs`
- Modify: `src-tauri/src/lib.rs`
- Test: `cargo test --manifest-path src-tauri/Cargo.toml`

**Interfaces:**
- Consumes: Win32 clipboard API (`AddClipboardFormatListener`), Win32 Shell_NotifyIcon
- Produces: Event-driven clipboard URL capture (0ms lag, no CPU polling) and native system tray

- [ ] **Step 1: Implement Win32 clipboard listener in `src-tauri/src/clipboard.rs`**

Use Windows API clipboard format listener to receive `WM_CLIPBOARDUPDATE` messages and notify the UI only when a valid download URL is copied.

- [ ] **Step 2: Implement native System Tray in `src-tauri/src/tray.rs`**

Create system tray with options: Show/Hide, Pause All, Resume All, Add URL, Exit.

- [ ] **Step 3: Run `cargo check` and tests**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add src-tauri/src/clipboard.rs src-tauri/src/tray.rs src-tauri/src/lib.rs
git commit -m "feat(tauri): add native Win32 clipboard hook and system tray"
```

---

### Task 8: Full Quality Gate & Verification

**Files:** All modified files across workspace.

- [ ] **Step 1: Run boundary checks**

Run: `pnpm run check:boundaries`
Expected: PASS

- [ ] **Step 2: Run extension tests and typecheck**

Run: `pnpm run typecheck:extension && pnpm run test:extension`
Expected: PASS

- [ ] **Step 3: Run renderer and core unit tests**

Run: `pnpm test`
Expected: PASS

- [ ] **Step 4: Run code formatting and linting**

Run: `pnpm run lint`
Expected: All files conform to Biome lint rules.

- [ ] **Step 5: Commit final verification**

```bash
git commit --allow-empty -m "chore: verify all test suites and quality gates"
```
