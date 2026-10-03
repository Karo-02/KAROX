import {
  MAX_CLIPBOARD_LINES,
  MAX_CLIPBOARD_TEXT,
} from '@shared/constants/capture'
import { analyzeDownloadInput } from '@shared/lib/download-source-input'
import { extractExtension } from '@shared/lib/path-ext'

function lastPathSegmentExtension(url: string): string {
  let pathname: string
  try {
    pathname = new URL(url).pathname
  } catch {
    return ''
  }
  const segment = pathname.slice(pathname.lastIndexOf('/') + 1)
  return extractExtension(segment).slice(1)
}

/**
 * Links in copied text that are worth offering for download. The whole text
 * must be links: one per line, at most `MAX_CLIPBOARD_LINES` lines and
 * `MAX_CLIPBOARD_TEXT` characters, every line a valid download source. Any
 * other text yields no links, so ordinary copied prose never triggers a
 * capture.
 *
 * Kept: explicit `magnet:` links, and http(s)/ftp URLs whose last path
 * segment has an extension in `fileTypes` (compared case-insensitively; the
 * query string and fragment are ignored). Bare info hashes are not kept even
 * though the add-task input accepts them, because any 40-hex string (such as
 * a commit id) would otherwise look like a magnet.
 */
export function extractCapturableUrls(
  text: string,
  fileTypes: readonly string[]
): string[] {
  if (text.length === 0 || text.length > MAX_CLIPBOARD_TEXT) return []
  const lines = analyzeDownloadInput(text)
  if (lines.length === 0 || lines.length > MAX_CLIPBOARD_LINES) return []
  if (lines.some((line) => !line.valid)) return []

  const wanted = new Set(fileTypes.map((type) => type.toLowerCase()))
  const urls: string[] = []
  for (const line of lines) {
    const { analysis } = line
    if (analysis.status !== 'accepted') return []
    const keep =
      analysis.protocol === 'magnet'
        ? /^\s*magnet:/i.test(line.raw)
        : wanted.has(lastPathSegmentExtension(analysis.requestUrl))
    if (keep && !urls.includes(line.url)) urls.push(line.url)
  }
  return urls
}
