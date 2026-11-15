import { ClipboardCapturePolicy } from '@core/capture/clipboard-capture-policy'
import type { EventBus } from '@core/events/event-bus'
import type { Logger } from '@core/logger'
import { CLIPBOARD_POLL_MS_DESKTOP } from '@shared/constants/capture'
import { Events } from '@shared/protocol/events'
import type { AddTaskIntent } from '@shared/schemas/add-task'
import type { AppSettings, MotrixAppSettings } from '@shared/types/settings'
import type { DownloadTask } from '@shared/types/task'
import { BrowserWindow, clipboard } from 'electron'

/**
 * What the monitor asks the shell to open. Shaped as `AddTaskUrlParams`
 * fields so the shell can spread it into `Events.SetAddTaskMode` with
 * `mode: 'links'`. `intent` is `capture` for a single http(s)/ftp link and
 * `add` for magnets or several links (one per line in `url`).
 */
export interface ClipboardCaptureRequest {
  url: string
  intent: AddTaskIntent
  source: 'clipboard'
}

export interface ClipboardMonitorDeps {
  eventBus: Pick<EventBus, 'on' | 'off'>
  getAppSettings: () => Pick<
    MotrixAppSettings,
    'clipboardMonitoring' | 'clipboardFileTypes'
  >
  listTasks: () => readonly Pick<DownloadTask, 'uris'>[]
  /** True while the add-task window is shown; copies are ignored then unless allowAccumulation is true. */
  isAddTaskWindowVisible?: () => boolean
  /** When true, allows copying subsequent links to accumulate even while add-task is visible. */
  allowAccumulation?: boolean
  openCapture: (request: ClipboardCaptureRequest) => void | Promise<void>
  /** Receives no clipboard text or links. */
  log: Pick<Logger, 'debug' | 'warn'>
  /** Defaults to Electron's clipboard. */
  readClipboardText?: () => Promise<string> | string
  /** Defaults to `BrowserWindow.getFocusedWindow() !== null`. */
  isAppFocused?: () => boolean
  pollMs?: number
}

export interface ClipboardMonitorHandle {
  /** Whether the monitor is currently polling. */
  isRunning(): boolean
  /** Resolves once queued clipboard reads have finished. */
  whenIdle(): Promise<void>
  destroy(): void
}

function captureRequestFor(urls: readonly string[]): ClipboardCaptureRequest {
  const single = urls.length === 1 && !/^magnet:/i.test(urls[0] ?? '')
  return {
    url: urls.join('\n'),
    intent: single ? 'capture' : 'add',
    source: 'clipboard',
  }
}

/**
 * Background clipboard capture for the Electron shell. While
 * `app.clipboardMonitoring` is on, it polls the clipboard every
 * `CLIPBOARD_POLL_MS` and offers copied download links through
 * `openCapture`. Starting and stopping follow `Events.SettingsChanged`.
 *
 * - The clipboard content present when monitoring starts is never offered.
 * - Copies made while an app window is focused (the app's own "copy link")
 *   or while the add-task window is visible are remembered and ignored.
 * - Clipboard reads can fail or return nothing under some Wayland
 *   compositors and sandboxes; the monitor then simply offers nothing.
 */
export function setupClipboardMonitor(
  deps: ClipboardMonitorDeps
): ClipboardMonitorHandle {
  const readText = deps.readClipboardText ?? (() => clipboard.readText())
  const isAppFocused =
    deps.isAppFocused ?? (() => BrowserWindow.getFocusedWindow() !== null)
  const pollMs = deps.pollMs ?? CLIPBOARD_POLL_MS_DESKTOP
  const policy = new ClipboardCapturePolicy({
    listTasks: deps.listTasks,
    log: deps.log,
  })
  let timer: ReturnType<typeof setInterval> | null = null
  // Bumped on every start/stop so a read that outlives its run is dropped.
  let generation = 0
  // Reads are asynchronous; seeding and polling run strictly in order, and a
  // slow read makes later ticks skip rather than pile up.
  let chain: Promise<void> = Promise.resolve()
  let tickQueued = false
  let readFailureReported = false

  function enqueue(operation: () => Promise<void>): void {
    chain = chain.then(operation).catch(() => {})
  }

  async function read(): Promise<string | null> {
    try {
      return await readText()
    } catch {
      if (!readFailureReported) {
        readFailureReported = true
        deps.log.warn('clipboard monitor could not read the clipboard')
      }
      return null
    }
  }

  async function poll(runGeneration: number): Promise<void> {
    const text = await read()
    if (runGeneration !== generation) return
    if (text === null || text.length === 0) return
    if (isAppFocused()) {
      policy.observe(text)
      return
    }
    if (deps.isAddTaskWindowVisible?.() && !deps.allowAccumulation) {
      policy.observe(text)
      return
    }
    const urls = policy.evaluate(text, deps.getAppSettings().clipboardFileTypes)
    if (urls.length === 0) return
    deps.log.debug({ count: urls.length }, 'clipboard links offered')
    try {
      await deps.openCapture(captureRequestFor(urls))
    } catch {
      deps.log.warn('clipboard capture could not open the add-task window')
    }
  }

  function start(): void {
    if (timer !== null) return
    const runGeneration = ++generation
    enqueue(async () => {
      const text = await read()
      if (runGeneration === generation) policy.seed(text ?? '')
    })
    timer = setInterval(() => {
      if (tickQueued) return
      tickQueued = true
      enqueue(async () => {
        try {
          await poll(runGeneration)
        } finally {
          tickQueued = false
        }
      })
    }, pollMs)
  }

  function stop(): void {
    if (timer === null) return
    generation++
    clearInterval(timer)
    timer = null
  }

  function apply(enabled: boolean): void {
    if (enabled) start()
    else stop()
  }

  function onSettingsChanged(payload: unknown): void {
    const { old, updated } = payload as {
      old: AppSettings
      updated: AppSettings
    }
    if (old.app.clipboardMonitoring === updated.app.clipboardMonitoring) return
    apply(updated.app.clipboardMonitoring)
  }

  deps.eventBus.on(Events.SettingsChanged, onSettingsChanged)
  apply(deps.getAppSettings().clipboardMonitoring)

  return {
    isRunning: () => timer !== null,
    whenIdle: () => chain,
    destroy() {
      deps.eventBus.off(Events.SettingsChanged, onSettingsChanged)
      stop()
    },
  }
}
