import { EventBus } from '@core/events/event-bus'
import { CLIPBOARD_POLL_MS } from '@shared/constants/capture'
import { Events } from '@shared/protocol/events'
import type { AppSettings } from '@shared/types/settings'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { electronMock } = vi.hoisted(() => ({
  electronMock: {
    clipboardText: '',
    focusedWindow: null as object | null,
    readText: vi.fn(),
    getFocusedWindow: vi.fn(),
  },
}))

vi.mock('electron', () => ({
  clipboard: { readText: electronMock.readText },
  BrowserWindow: { getFocusedWindow: electronMock.getFocusedWindow },
}))

import {
  type ClipboardMonitorDeps,
  setupClipboardMonitor,
} from './clipboard-monitor'

const ZIP = 'https://example.com/archive.zip'
const ISO = 'https://example.com/disk.iso'
const MAGNET = 'magnet:?xt=urn:btih:a03e3f9a05341aa336e9d9d3f06b33cddafe0bdc'

function settingsPayload(old: boolean, updated: boolean) {
  return {
    old: { app: { clipboardMonitoring: old } } as unknown as AppSettings,
    updated: {
      app: { clipboardMonitoring: updated },
    } as unknown as AppSettings,
  }
}

function setup(over: Partial<ClipboardMonitorDeps> = {}) {
  const bus = new EventBus()
  const settings = {
    clipboardMonitoring: true,
    clipboardFileTypes: ['zip', 'iso'],
  }
  let addTaskVisible = false
  const openCapture = vi.fn()
  const log = { debug: vi.fn(), warn: vi.fn() }
  const tasks: { uris: string[] }[] = []
  const monitor = setupClipboardMonitor({
    eventBus: bus,
    getAppSettings: () => settings,
    listTasks: () => tasks,
    isAddTaskWindowVisible: () => addTaskVisible,
    openCapture,
    log,
    ...over,
  })
  // The startup seed read is asynchronous; let it finish before copying.
  const seeded = monitor.whenIdle()
  const copy = async (text: string) => {
    await seeded
    electronMock.clipboardText = text
    await vi.advanceTimersByTimeAsync(CLIPBOARD_POLL_MS)
    await monitor.whenIdle()
  }
  return {
    bus,
    settings,
    monitor,
    openCapture,
    log,
    tasks,
    copy,
    setAddTaskVisible: (value: boolean) => {
      addTaskVisible = value
    },
  }
}

describe('setupClipboardMonitor', () => {
  let active: ReturnType<typeof setup> | null = null
  const start = (over?: Partial<ClipboardMonitorDeps>) => {
    active = setup(over)
    return active
  }

  beforeEach(() => {
    vi.useFakeTimers()
    electronMock.clipboardText = ''
    electronMock.focusedWindow = null
    electronMock.readText.mockReset()
    electronMock.readText.mockImplementation(
      async () => electronMock.clipboardText
    )
    electronMock.getFocusedWindow.mockReset()
    electronMock.getFocusedWindow.mockImplementation(
      () => electronMock.focusedWindow
    )
  })

  afterEach(() => {
    active?.monitor.destroy()
    active = null
    vi.useRealTimers()
  })

  it('offers a newly copied download link as a capture', async () => {
    const { copy, openCapture } = start()
    await copy(ZIP)
    expect(openCapture).toHaveBeenCalledTimes(1)
    expect(openCapture).toHaveBeenCalledWith({
      url: ZIP,
      intent: 'capture',
      source: 'clipboard',
    })
  })

  it('ignores the clipboard content present when monitoring starts', async () => {
    electronMock.clipboardText = ZIP
    const { monitor, openCapture } = start()
    await vi.advanceTimersByTimeAsync(CLIPBOARD_POLL_MS * 3)
    await monitor.whenIdle()
    expect(openCapture).not.toHaveBeenCalled()
  })

  it('ignores duplicates', async () => {
    const { copy, openCapture } = start()
    await copy(ZIP)
    await copy(ZIP)
    await copy(ISO)
    await copy(ZIP)
    expect(openCapture.mock.calls.map(([request]) => request.url)).toEqual([
      ZIP,
      ISO,
    ])
  })

  it('ignores copies made while an app window is focused', async () => {
    const { copy, openCapture } = start()
    electronMock.focusedWindow = {}
    await copy(ZIP)
    expect(openCapture).not.toHaveBeenCalled()
    // Leaving the app does not resurrect its own copy.
    electronMock.focusedWindow = null
    await copy(ZIP)
    expect(openCapture).not.toHaveBeenCalled()
    await copy(ISO)
    expect(openCapture).toHaveBeenCalledTimes(1)
  })

  it('ignores copies while the add-task window is visible', async () => {
    const { copy, openCapture, setAddTaskVisible } = start()
    setAddTaskVisible(true)
    await copy(ZIP)
    expect(openCapture).not.toHaveBeenCalled()
  })

  it('ignores links whose extension is not configured', async () => {
    const { copy, openCapture, settings } = start()
    await copy('https://example.com/page.html')
    await copy('https://example.com/movie.mkv')
    expect(openCapture).not.toHaveBeenCalled()
    settings.clipboardFileTypes = ['mkv']
    await copy('https://example.com/other.mkv')
    expect(openCapture).toHaveBeenCalledTimes(1)
  })

  it('skips links that already have a task', async () => {
    const { copy, openCapture, tasks } = start()
    tasks.push({ uris: [ZIP] })
    await copy(ZIP)
    expect(openCapture).not.toHaveBeenCalled()
  })

  it('opens magnets and multiple links in the add intent', async () => {
    const { copy, openCapture } = start()
    await copy(MAGNET)
    await copy(`${ZIP}\n${ISO}`)
    expect(openCapture.mock.calls.map(([request]) => request)).toEqual([
      { url: MAGNET, intent: 'add', source: 'clipboard' },
      { url: `${ZIP}\n${ISO}`, intent: 'add', source: 'clipboard' },
    ])
  })

  it('does not poll while monitoring is off and follows settings changes', async () => {
    electronMock.clipboardText = 'stale'
    const { bus, monitor, copy, openCapture } = start({
      getAppSettings: () => ({
        clipboardMonitoring: false,
        clipboardFileTypes: ['zip', 'iso'],
      }),
    })
    expect(monitor.isRunning()).toBe(false)
    await vi.advanceTimersByTimeAsync(CLIPBOARD_POLL_MS * 3)
    expect(electronMock.readText).not.toHaveBeenCalled()

    electronMock.clipboardText = ZIP
    bus.emit(Events.SettingsChanged, settingsPayload(false, true))
    expect(monitor.isRunning()).toBe(true)
    // Content copied before enabling is the seed and never fires.
    await copy(ZIP)
    expect(openCapture).not.toHaveBeenCalled()
    await copy(ISO)
    expect(openCapture).toHaveBeenCalledTimes(1)

    bus.emit(Events.SettingsChanged, settingsPayload(true, false))
    expect(monitor.isRunning()).toBe(false)
    electronMock.readText.mockClear()
    await vi.advanceTimersByTimeAsync(CLIPBOARD_POLL_MS * 3)
    expect(electronMock.readText).not.toHaveBeenCalled()
  })

  it('stops polling and unsubscribes on destroy', async () => {
    const { bus, monitor } = start()
    await monitor.whenIdle()
    monitor.destroy()
    expect(monitor.isRunning()).toBe(false)
    electronMock.readText.mockClear()
    await vi.advanceTimersByTimeAsync(CLIPBOARD_POLL_MS * 3)
    bus.emit(Events.SettingsChanged, settingsPayload(false, true))
    expect(monitor.isRunning()).toBe(false)
    expect(electronMock.readText).not.toHaveBeenCalled()
  })

  it('survives clipboard read failures and reports them once', async () => {
    const { copy, log, openCapture } = start()
    electronMock.readText.mockRejectedValue(new Error('no clipboard'))
    await copy(ZIP)
    await copy(ISO)
    expect(log.warn).toHaveBeenCalledTimes(1)
    electronMock.readText.mockImplementation(
      async () => electronMock.clipboardText
    )
    await copy(ZIP)
    expect(openCapture).toHaveBeenCalledTimes(1)
  })

  it('never logs clipboard text', async () => {
    const secret = 'https://private.example/secret-build.zip?token=abc'
    electronMock.clipboardText = 'initial private note'
    const openCapture = vi.fn(() => Promise.reject(new Error(secret)))
    const { copy, log } = start({ openCapture })
    await copy(secret)
    await copy('ordinary private text')
    await copy(`${secret}\n${ISO}`)
    electronMock.readText.mockRejectedValue(new Error(secret))
    await copy(ZIP)
    // The secret link was offered (and its opening failed), so the offer and
    // failure paths both logged.
    expect(openCapture).toHaveBeenCalledWith(
      expect.objectContaining({ url: secret })
    )
    expect(log.debug).toHaveBeenCalled()
    expect(log.warn).toHaveBeenCalled()
    const logged = JSON.stringify([
      ...log.debug.mock.calls,
      ...log.warn.mock.calls,
    ])
    for (const fragment of [
      'private.example',
      'token',
      'secret-build',
      'example.com',
      'initial private note',
      'ordinary private text',
    ]) {
      expect(logged).not.toContain(fragment)
    }
  })

  it('extracts links from HTML DOM fragment with link text description', async () => {
    let currentHtml = ''
    const openCapture = vi.fn()
    const { copy } = start({
      openCapture,
      readClipboardHtml: async () => currentHtml,
    })

    currentHtml = `
      <div>
        <a href="${ZIP}">Windows 11 Setup</a>
        <a href="${ISO}">Ubuntu ISO</a>
      </div>
    `
    await copy('Windows 11 Setup Ubuntu ISO')

    expect(openCapture).toHaveBeenCalledWith(
      expect.objectContaining({
        url: `${ZIP}\n${ISO}`,
        intent: 'add',
        items: [
          { url: ZIP, text: 'Windows 11 Setup' },
          { url: ISO, text: 'Ubuntu ISO' },
        ],
      })
    )
  })
})
