/**
 * Pure classification of offered links for the link picker: the file name a
 * URL suggests, its extension, a download category, whether it looks like a
 * web page, and the key under which two links count as duplicates.
 *
 * No network access: a `Content-Disposition` name is unknown here, so the
 * name always comes from the URL itself (or a magnet's `dn=`).
 */

/** Download categories, in the order the picker lists them. */
export const LINK_CATEGORIES = [
  'video',
  'music',
  'compressed',
  'documents',
  'programs',
  'images',
  'other',
] as const

export type LinkCategory = (typeof LINK_CATEGORIES)[number]

/** Longest derived file name, in UTF-16 units. */
export const MAX_LINK_FILENAME_LENGTH = 255

const EXTENSION = /^[a-z0-9]{1,10}$/
const MAGNET = /^magnet:\?/i
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this strips
const UNSAFE_FILENAME_CHARS = /[\u0000-\u001f\u007f-\u009f/\\]/g

const CATEGORY_EXTENSIONS: Record<Exclude<LinkCategory, 'other'>, string[]> = {
  video: [
    '3g2',
    '3gp',
    'asf',
    'avi',
    'f4v',
    'flv',
    'm2ts',
    'm4v',
    'mkv',
    'mov',
    'mp4',
    'mpeg',
    'mpg',
    'mts',
    'ogv',
    'rm',
    'rmvb',
    'ts',
    'vob',
    'webm',
    'wmv',
  ],
  music: [
    'aac',
    'aif',
    'aiff',
    'alac',
    'amr',
    'ape',
    'flac',
    'm4a',
    'mid',
    'midi',
    'mp3',
    'oga',
    'ogg',
    'opus',
    'wav',
    'wma',
  ],
  compressed: [
    '7z',
    'ace',
    'arj',
    'bz2',
    'cab',
    'gz',
    'lz',
    'lzma',
    'rar',
    'sit',
    'sitx',
    'tar',
    'tbz',
    'tbz2',
    'tgz',
    'txz',
    'xz',
    'z',
    'zip',
    'zst',
  ],
  documents: [
    'azw',
    'azw3',
    'cbr',
    'cbz',
    'chm',
    'csv',
    'djvu',
    'doc',
    'docx',
    'epub',
    'md',
    'mobi',
    'odp',
    'ods',
    'odt',
    'pdf',
    'ppt',
    'pptx',
    'rtf',
    'txt',
    'xls',
    'xlsx',
  ],
  programs: [
    'aab',
    'apk',
    'appimage',
    'appx',
    'appxbundle',
    'bin',
    'deb',
    'dmg',
    'exe',
    'flatpak',
    'img',
    'iso',
    'jar',
    'msi',
    'msix',
    'pkg',
    'rpm',
    'run',
    'snap',
    'xapk',
  ],
  images: [
    'avif',
    'bmp',
    'gif',
    'heic',
    'heif',
    'ico',
    'jpeg',
    'jpg',
    'png',
    'psd',
    'svg',
    'tif',
    'tiff',
    'webp',
  ],
}

const CATEGORY_BY_EXTENSION: ReadonlyMap<string, LinkCategory> = new Map(
  Object.entries(CATEGORY_EXTENSIONS).flatMap(([category, extensions]) =>
    extensions.map((extension) => [extension, category as LinkCategory])
  )
)

/** Extensions served as web pages rather than files. A link without any
 *  extension counts as a page too (see {@link classifyLink}). */
const WEB_PAGE_EXTENSIONS: ReadonlySet<string> = new Set([
  'asp',
  'aspx',
  'htm',
  'html',
  'jsp',
  'php',
  'shtml',
  'xhtml',
])

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * Make a decoded name usable as a single path segment: path separators and
 * control characters become `_`, surrounding whitespace and dots go, and the
 * result is capped at {@link MAX_LINK_FILENAME_LENGTH}.
 */
export function sanitizeLinkFilename(name: string): string {
  const cleaned = name
    .replace(UNSAFE_FILENAME_CHARS, '_')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .trim()
  return cleaned.slice(0, MAX_LINK_FILENAME_LENGTH)
}

/** Lowercase extension of a file name without the dot, or `''`. Only
 *  1–10 ASCII letters/digits count as an extension. */
export function linkExtension(filename: string): string {
  const dot = filename.lastIndexOf('.')
  if (dot <= 0 || dot === filename.length - 1) return ''
  const extension = filename.slice(dot + 1).toLowerCase()
  return EXTENSION.test(extension) ? extension : ''
}

export function categorizeExtension(extension: string): LinkCategory {
  return CATEGORY_BY_EXTENSION.get(extension.toLowerCase()) ?? 'other'
}

function magnetDisplayName(url: string): string {
  const query = url.slice(url.indexOf('?') + 1)
  let hash = ''
  for (const pair of query.split('&')) {
    const eq = pair.indexOf('=')
    const key = (eq < 0 ? pair : pair.slice(0, eq)).toLowerCase()
    const value = eq < 0 ? '' : pair.slice(eq + 1)
    if (key === 'dn' && value) {
      return sanitizeLinkFilename(safeDecode(value.replace(/\+/g, ' ')))
    }
    if (key === 'xt' && !hash) {
      const match = /^urn:btih:([a-z0-9]+)$/i.exec(safeDecode(value))
      if (match?.[1]) hash = match[1].toLowerCase()
    }
  }
  return hash
}

export interface LinkClassification {
  /** Display/suggested file name; `''` when the URL suggests none. */
  filename: string
  /** Lowercase extension without the dot, or `''`. */
  extension: string
  category: LinkCategory
  /** An http(s) page rather than a file: a web-page extension or none. */
  isWebPage: boolean
}

/**
 * Classify one link. For http(s)/ftp the name is the last non-empty path
 * segment, percent-decoded, with the query and fragment ignored; a URL whose
 * path names nothing shows its host name instead (and has no extension).
 * A magnet's name is its `dn=` parameter, else its BitTorrent info hash.
 */
export function classifyLink(url: string): LinkClassification {
  if (MAGNET.test(url)) {
    const filename = magnetDisplayName(url)
    const extension = linkExtension(filename)
    return {
      filename,
      extension,
      category: categorizeExtension(extension),
      isWebPage: false,
    }
  }
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return { filename: '', extension: '', category: 'other', isWebPage: false }
  }
  const segments = parsed.pathname.split('/').filter((s) => s.length > 0)
  const last = segments.at(-1) ?? ''
  const segmentName = sanitizeLinkFilename(safeDecode(last))
  const extension = linkExtension(segmentName)
  const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:'
  return {
    filename: segmentName || parsed.hostname,
    extension,
    category: categorizeExtension(extension),
    isWebPage:
      isHttp && (extension === '' || WEB_PAGE_EXTENSIONS.has(extension)),
  }
}

/**
 * The key under which two offered links are the same download: the parsed
 * URL without its fragment (scheme and host case, default ports and
 * percent-encoding normalized by the URL parser). A magnet or an unparsable
 * value is compared without its fragment as written.
 */
export function normalizeLinkForDuplicate(url: string): string {
  if (!MAGNET.test(url)) {
    try {
      const parsed = new URL(url)
      parsed.hash = ''
      return parsed.href
    } catch {
      // Fall through to the textual form.
    }
  }
  const hash = url.indexOf('#')
  return (hash < 0 ? url : url.slice(0, hash)).trim()
}

/**
 * For each URL, the index of the earlier URL it duplicates, or `null` for
 * the first occurrence.
 */
export function findDuplicateLinks(urls: readonly string[]): (number | null)[] {
  const first = new Map<string, number>()
  return urls.map((url, index) => {
    const key = normalizeLinkForDuplicate(url)
    const earlier = first.get(key)
    if (earlier !== undefined) return earlier
    first.set(key, index)
    return null
  })
}
