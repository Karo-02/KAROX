import { openAddTaskDialog } from '@renderer/lib/open-add-task-dialog'
import { transport } from '@renderer/lib/transport'
import { DEFAULT_CAPTURE_FILE_TYPES } from '@shared/constants/capture'
import { extractCapturableUrls } from '@shared/lib/clipboard-capture'
import { Events } from '@shared/protocol/events'
import { Queries } from '@shared/protocol/queries'
import type { AppSettings } from '@shared/types/settings'
import { useEffect, useRef } from 'react'
import { useTransportMirror } from './use-transport-mirror'

/** How many distinct clipboard values the focus read remembers. */
const SEEN_LIMIT = 20

const EDITABLE_SELECTOR =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'

/** Pasting into a field means typing, not offering a link to the app. */
function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (target instanceof HTMLElement && target.isContentEditable) return true
  return target.closest(EDITABLE_SELECTOR) !== null
}

interface CaptureSettings {
  enabled: boolean
  fileTypes: readonly string[]
}

/**
 * Web shell stand-in for the desktop clipboard monitor. Browsers do not let a
 * page watch the clipboard, so this reacts to two things the user does:
 *
 * - a `paste` outside any editable element, which carries the text with no
 *   permission prompt; and
 * - the window regaining focus, where one `readText()` is made only if the
 *   browser has already granted `clipboard-read` (Chromium), never prompting.
 *
 * Text that is nothing but capturable links opens the capture dialog. It does
 * nothing in the desktop shell (the main process owns clipboard capture
 * there), nor while `app.clipboardMonitoring` is off.
 */
export function usePasteCapture(): void {
  const settings = useRef<CaptureSettings>({ enabled: false, fileTypes: [] })
  const seen = useRef<string[]>([])
  // Reads the clipboard without offering it; set once the listeners exist.
  const seed = useRef<(() => void) | null>(null)
  const seeded = useRef(false)

  useTransportMirror({
    events: [Events.SettingsChanged],
    refreshOnSettingsSave: true,
    refetchOnFocus: false,
    load: async (stale, read) => {
      if (transport.platform !== 'web') return
      const loaded = (await read(Queries.GetSettings)) as
        | AppSettings
        | undefined
      if (stale()) return
      const app = loaded?.app
      settings.current = {
        enabled: app?.clipboardMonitoring === true,
        fileTypes: Array.isArray(app?.clipboardFileTypes)
          ? app.clipboardFileTypes
          : DEFAULT_CAPTURE_FILE_TYPES,
      }
      // Content copied before monitoring began is stale, like on desktop.
      if (settings.current.enabled && !seeded.current) {
        seeded.current = true
        seed.current?.()
      }
    },
  })

  useEffect(() => {
    if (transport.platform !== 'web') return

    const remember = (text: string): boolean => {
      if (seen.current.includes(text)) return false
      seen.current = [...seen.current, text].slice(-SEEN_LIMIT)
      return true
    }

    const offer = (text: string) => {
      const urls = extractCapturableUrls(text, settings.current.fileTypes)
      if (urls.length === 0) return
      void openAddTaskDialog({
        mode: 'links',
        url: urls.join('\n'),
        intent: 'capture',
        source: 'clipboard',
      }).catch(() => undefined)
    }

    const onPaste = (event: ClipboardEvent) => {
      try {
        if (!settings.current.enabled || event.defaultPrevented) return
        if (isEditableTarget(event.target)) return
        const text = event.clipboardData?.getData('text') ?? ''
        if (!text.trim()) return
        // A deliberate paste always counts; remembering it keeps the focus
        // read from offering the same text again.
        remember(text)
        offer(text)
      } catch {
        // Clipboard data is best effort; a failure must not break pasting.
      }
    }

    let reading = false
    const readOnFocus = async (offerResult: boolean) => {
      if (reading || !settings.current.enabled) return
      reading = true
      try {
        const permission = await navigator.permissions.query({
          name: 'clipboard-read' as PermissionName,
        })
        if (permission.state !== 'granted') return
        const text = await navigator.clipboard.readText()
        if (!text.trim() || !remember(text)) return
        if (offerResult) offer(text)
      } catch {
        // No Permissions API, no clipboard access or a rejected read.
      } finally {
        reading = false
      }
    }
    const onFocus = () => void readOnFocus(true)
    seed.current = () => void readOnFocus(false)

    window.addEventListener('paste', onPaste)
    window.addEventListener('focus', onFocus)
    return () => {
      seed.current = null
      window.removeEventListener('paste', onPaste)
      window.removeEventListener('focus', onFocus)
    }
  }, [])
}
