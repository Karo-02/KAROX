import { Events } from '@shared/protocol/events'
import { screen } from 'electron'
import type { WindowManager } from '../window/window-manager'

export interface AccumulatedLinkItem {
  url: string
  addedAt: number
  text?: string
}

export interface ClipboardAccumulatorDeps {
  windowManager: WindowManager
  onOpenSingleTask: (url: string) => void
  onOpenBatchDownload: (urls: string[]) => void
  getDisplayBounds?: () => { width: number; x: number; y: number }
}

export class ClipboardLinkAccumulator {
  private links: AccumulatedLinkItem[] = []
  private seenUrls = new Set<string>()

  constructor(private deps: ClipboardAccumulatorDeps) {}

  get count(): number {
    return this.links.length
  }

  getAccumulatedUrls(): string[] {
    return this.links.map((l) => l.url)
  }

  handleCopiedUrls(urls: readonly string[]): boolean {
    const freshUrls: string[] = []

    for (const rawUrl of urls) {
      const url = rawUrl.trim()
      if (!url) continue
      // Ignore duplicates: exact match or previously accumulated
      if (this.seenUrls.has(url)) continue

      this.seenUrls.add(url)
      freshUrls.push(url)
      this.links.push({
        url,
        addedAt: Date.now(),
      })
    }

    if (freshUrls.length === 0) {
      // Duplicate link copied: per user requirement, ignore and do not open anything
      return false
    }

    if (this.links.length === 1) {
      // 1st distinct link copied: single download mode pinned to screen
      this.deps.onOpenSingleTask(this.links[0].url)
    } else {
      // 2nd, 3rd, ... distinct links copied: multi download mode
      // Hide single add-task window so it doesn't clutter the screen
      const addWin = this.deps.windowManager.get('add-task')
      if (addWin && !addWin.isDestroyed() && addWin.isVisible()) {
        addWin.hide()
      }

      // Show and position floating badge in top-right corner of the primary display
      this.showFloatingBadge()
      this.broadcastUpdate()
    }

    return true
  }

  showFloatingBadge(): void {
    const bounds =
      this.deps.getDisplayBounds?.() ??
      (screen?.getPrimaryDisplay
        ? screen.getPrimaryDisplay().workArea
        : { width: 1920, x: 0, y: 0 })

    const badgeWidth = 140
    const badgeHeight = 48
    const posX = bounds.x + bounds.width - badgeWidth - 24
    const posY = bounds.y + 40

    const badgeWin = this.deps.windowManager.get('floating-badge')
    if (!badgeWin || badgeWin.isDestroyed()) {
      this.deps.windowManager.open('floating-badge')
    }

    const win = this.deps.windowManager.get('floating-badge')
    if (win && !win.isDestroyed()) {
      win.setBounds({
        x: Math.round(posX),
        y: Math.round(posY),
        width: badgeWidth,
        height: badgeHeight,
      })
      win.setAlwaysOnTop(true, 'screen-saver')
      win.showInactive()
    }
  }

  hideFloatingBadge(): void {
    const badgeWin = this.deps.windowManager.get('floating-badge')
    if (badgeWin && !badgeWin.isDestroyed() && badgeWin.isVisible()) {
      badgeWin.hide()
    }
  }

  broadcastUpdate(): void {
    const payload = {
      count: this.links.length,
      links: this.links.map((l) => l.url),
    }
    this.deps.windowManager.broadcast(Events.LinkAccumulatorUpdated, payload)
  }

  openBatchDownloader(): void {
    const urls = this.links.map((l) => l.url)
    this.hideFloatingBadge()
    if (urls.length > 0) {
      this.deps.onOpenBatchDownload(urls)
    }
  }

  dismiss(): void {
    this.links = []
    this.seenUrls.clear()
    this.hideFloatingBadge()
    this.broadcastUpdate()
  }

  reset(): void {
    this.dismiss()
  }
}
