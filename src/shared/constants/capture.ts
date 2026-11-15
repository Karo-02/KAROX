/** Download capture tuning for clipboard and browser capture. Pure data only. */

/** File extensions (lowercase, no dot) a copied link must end with to be
 *  offered for download. Users can replace the list in settings. */
export const DEFAULT_CAPTURE_FILE_TYPES: readonly string[] = [
  // Archives
  'zip',
  'rar',
  '7z',
  'gz',
  'tgz',
  'bz2',
  'xz',
  'zst',
  'tar',
  'iso',
  'img',
  // Installers and packages
  'exe',
  'msi',
  'msix',
  'dmg',
  'pkg',
  'deb',
  'rpm',
  'apk',
  'appimage',
  'flatpak',
  'snap',
  'jar',
  'bin',
  // Video
  'mp4',
  'm4v',
  'mkv',
  'webm',
  'avi',
  'mov',
  'wmv',
  'flv',
  'mpg',
  'mpeg',
  'ts',
  // Audio
  'mp3',
  'm4a',
  'aac',
  'flac',
  'wav',
  'ogg',
  'opus',
  // Documents and books
  'pdf',
  'epub',
  'mobi',
  'azw3',
  'cbz',
  'cbr',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  // Torrents
  'torrent',
]

/** Interval for a host clipboard monitor's polling. */
export const CLIPBOARD_POLL_MS = 1000

/** Fast high-responsiveness interval for desktop clipboard capture (<200ms target). */
export const CLIPBOARD_POLL_MS_DESKTOP = 150

/** How long a browser capture may wait for the user's decision. */
export const CAPTURE_TIMEOUT_MS = 600_000

/** Clipboard text longer than this is never inspected for links. */
export const MAX_CLIPBOARD_TEXT = 8192

/** Clipboard text with more lines than this is never inspected for links. */
export const MAX_CLIPBOARD_LINES = 20
