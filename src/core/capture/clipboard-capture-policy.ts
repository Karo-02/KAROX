import { createHash } from 'node:crypto'
import type { Logger } from '@core/logger'
import { extractCapturableUrls } from '@shared/lib/clipboard-capture'
import type { DownloadTask } from '@shared/types/task'

/** How many recent clipboard texts and links are remembered. */
export const CLIPBOARD_DEDUPE_CAPACITY = 50

export interface ClipboardCapturePolicyDeps {
  /** Current tasks; a link already downloading or downloaded is skipped. */
  listTasks: () => readonly Pick<DownloadTask, 'uris'>[]
  /** Receives counts only, never clipboard text or links. */
  log?: Pick<Logger, 'debug'>
  capacity?: number
}

function digest(kind: 'text' | 'url', value: string): string {
  return createHash('sha256')
    .update(kind)
    .update('\0')
    .update(value)
    .digest('hex')
}

/**
 * Decides which copied links are worth offering for download. Host-neutral;
 * a shell's clipboard monitor feeds it every clipboard value it reads.
 *
 * Only hashes are retained: a ring of the last `capacity` clipboard texts and
 * links. A text or link in the ring is never offered again, so an unchanged
 * clipboard, a re-copied link, or the content present when monitoring
 * started (`seed`) does not reopen the dialog.
 */
export class ClipboardCapturePolicy {
  private readonly ring: string[] = []
  private readonly seen = new Set<string>()
  private readonly capacity: number

  constructor(private readonly deps: ClipboardCapturePolicyDeps) {
    this.capacity = deps.capacity ?? CLIPBOARD_DEDUPE_CAPACITY
  }

  /** Forget everything, then treat `text` as already seen. Call when
   *  monitoring starts so stale clipboard content never fires. */
  seed(text: string): void {
    this.ring.length = 0
    this.seen.clear()
    this.observe(text)
  }

  /** Remember `text` without offering it, e.g. a copy made inside the app. */
  observe(text: string): void {
    this.remember(digest('text', text))
  }

  /**
   * Evaluates explicit candidate URLs against seen ring and existing tasks.
   */
  evaluateLinks(candidates: readonly string[], rawDigestKey: string): string[] {
    const textKey = digest('text', rawDigestKey)
    if (this.seen.has(textKey)) return []
    this.remember(textKey)

    if (candidates.length === 0) return []
    const known = new Set<string>()
    for (const task of this.deps.listTasks()) {
      for (const uri of task.uris) known.add(uri)
    }
    const offered: string[] = []
    for (const url of candidates) {
      const urlKey = digest('url', url)
      const duplicate = this.seen.has(urlKey)
      this.remember(urlKey)
      if (!duplicate && !known.has(url)) offered.push(url)
    }
    this.deps.log?.debug(
      { candidates: candidates.length, offered: offered.length },
      'clipboard links evaluated'
    )
    return offered
  }

  /**
   * Links in `text` to offer, in order. Each is remembered, so the same
   * clipboard value or link yields nothing on later calls.
   */
  evaluate(text: string, fileTypes: readonly string[]): string[] {
    const textKey = digest('text', text)
    if (this.seen.has(textKey)) return []
    this.remember(textKey)

    const candidates = extractCapturableUrls(text, fileTypes)
    if (candidates.length === 0) return []
    const known = new Set<string>()
    for (const task of this.deps.listTasks()) {
      for (const uri of task.uris) known.add(uri)
    }
    const offered: string[] = []
    for (const url of candidates) {
      const urlKey = digest('url', url)
      const duplicate = this.seen.has(urlKey)
      this.remember(urlKey)
      if (!duplicate && !known.has(url)) offered.push(url)
    }
    this.deps.log?.debug(
      { candidates: candidates.length, offered: offered.length },
      'clipboard links evaluated'
    )
    return offered
  }

  private remember(key: string): void {
    if (this.seen.has(key)) {
      // Refresh recency so a frequently seen value is not evicted first.
      this.ring.splice(this.ring.indexOf(key), 1)
      this.ring.push(key)
      return
    }
    this.seen.add(key)
    this.ring.push(key)
    while (this.ring.length > this.capacity) {
      const evicted = this.ring.shift()
      if (evicted !== undefined) this.seen.delete(evicted)
    }
  }
}
