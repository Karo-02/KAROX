import {
  INCOMPLETE_SUFFIX,
  incompleteSuffixOf,
} from '@shared/constants/incomplete'

/**
 * Where a new partial download for `finalPath` is written: the final path
 * plus the current incomplete suffix, unconditionally. A final name that
 * itself ends in a recognized suffix (a user downloading `notes.motrix`) is
 * still a final name, so its partial is `notes.motrix.karox`. This matches
 * the engine's `out=<finalName><INCOMPLETE_SUFFIX>` byte for byte; writers
 * that derive a partial path from a final path must use this, not
 * `toTempPath`.
 */
export function toIncompletePath(finalPath: string): string {
  return `${finalPath}${INCOMPLETE_SUFFIX}`
}

/**
 * Normalize a path that may already be a partial download: a path ending in
 * any recognized incomplete suffix (current or Motrix) is returned as-is,
 * otherwise the current suffix is appended. Because it cannot tell a
 * partial from a final name ending in a suffix, it never derives a new
 * partial from a final path; see `toIncompletePath`.
 */
export function toTempPath(path: string): string {
  if (incompleteSuffixOf(path)) return path
  return toIncompletePath(path)
}

/** Strip one recognized incomplete suffix (current or Motrix), if present. */
export function toFinalPath(path: string): string {
  const suffix = incompleteSuffixOf(path)
  if (!suffix) return path
  return path.slice(0, path.length - suffix.length)
}

/** Whether `path` ends in a recognized incomplete suffix (current or Motrix). */
export function isTempPath(path: string): boolean {
  return incompleteSuffixOf(path) !== null
}
