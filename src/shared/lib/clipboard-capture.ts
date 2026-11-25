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

export interface ExtractedLink {
  url: string
  text?: string
}

/**
 * Extracts links from HTML fragment (such as copied browser DOM selection).
 * Parses <a href="..."> tags, decodes entity chars, extracts text.
 */
export function extractHyperlinksFromHtml(html: string): ExtractedLink[] {
  if (!html?.includes('<a')) return []
  const links: ExtractedLink[] = []
  const seen = new Set<string>()

  const aRegex =
    /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi
  let match: RegExpExecArray | null = aRegex.exec(html)

  while (match !== null) {
    const rawHref = match[1] ?? match[2] ?? match[3] ?? ''
    const cleanHref = rawHref
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .trim()

    if (
      cleanHref &&
      !cleanHref.startsWith('#') &&
      !cleanHref.startsWith('javascript:') &&
      /^(https?|ftp|magnet):/i.test(cleanHref) &&
      !seen.has(cleanHref)
    ) {
      seen.add(cleanHref)
      const rawText = match[4]?.replace(/<[^>]+>/g, '').trim() || undefined
      links.push({ url: cleanHref, text: rawText })
    }

    match = aRegex.exec(html)
  }

  return links
}

/**
 * Robust extractor that extracts capturable URLs from either clipboard text or HTML.
 * If HTML contains multiple hyperlinks, or text contains multiple URLs, returns all of them.
 * If only 1 URL is found, falls back to extension checking against fileTypes.
 */
export function extractBatchUrlsFromTextOrHtml(
  text: string,
  html?: string,
  fileTypes: readonly string[] = []
): ExtractedLink[] {
  // 1. Try extracting from HTML first (e.g. browser selection Ctrl+C)
  if (html) {
    const fromHtml = extractHyperlinksFromHtml(html)
    if (fromHtml.length >= 2) {
      return fromHtml
    }
    if (fromHtml.length === 1) {
      const ext = lastPathSegmentExtension(fromHtml[0].url)
      const wanted = new Set(fileTypes.map((t) => t.toLowerCase()))
      if (fromHtml[0].url.startsWith('magnet:') || wanted.has(ext)) {
        return fromHtml
      }
    }
  }

  // 2. Try standard line-by-line extraction
  const standard = extractCapturableUrls(text, fileTypes)
  if (standard.length > 0) {
    return standard.map((url) => ({ url }))
  }

  // 3. If line-by-line failed (e.g. URLs embedded in prose or text), search for URLs via regex
  const urlRegex = /\b(?:https?:\/\/[^\s<>"'`]+|magnet:\?[^\s<>"'`]+)/gi
  const foundUrls: string[] = []
  let urlMatch: RegExpExecArray | null = urlRegex.exec(text)
  while (urlMatch !== null) {
    const u = urlMatch[0].trim()
    if (!foundUrls.includes(u)) {
      foundUrls.push(u)
    }
    urlMatch = urlRegex.exec(text)
  }

  if (foundUrls.length >= 2) {
    return foundUrls.map((url) => ({ url }))
  }

  return []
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
