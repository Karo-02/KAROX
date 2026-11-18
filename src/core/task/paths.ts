import path from 'node:path'
import {
  INCOMPLETE_SUFFIX,
  incompleteSuffixOf,
} from '@shared/constants/incomplete'
import { outputPathIdentity } from './output-path-identity'

/** Default folder name used by IDM-style temporary download staging. */
export const DEFAULT_TEMP_DOWNLOAD_FOLDER_NAME = 'Download Data'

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
 * Resolve the isolated per-task directory inside the temporary `Download Data`
 * staging root. When `customTempDir` is blank, places `Download Data` inside
 * `effectiveSaveDir` so completion is an instant same-volume atomic move.
 */
export function resolveHttpStagingDir(
  taskId: string,
  effectiveSaveDir: string,
  customTempDir?: string
): string {
  const trimmed = customTempDir?.trim() ?? ''
  const root =
    trimmed.length > 0 && path.isAbsolute(trimmed)
      ? trimmed
      : path.join(effectiveSaveDir, DEFAULT_TEMP_DOWNLOAD_FOLDER_NAME)
  return path.join(root, taskId)
}

/**
 * True strictly when `diskPath` lives inside a dedicated per-task staging
 * folder named `taskId` that is distinct from both the final file's parent
 * directory and the task's `saveDir`. Used to safely remove the empty
 * per-task folder after completion or cancellation without ever touching a
 * user's destination directory.
 */
export function isPerTaskStagingDir(
  diskPath: string,
  finalPath: string,
  saveDir: string,
  taskId: string
): boolean {
  if (!diskPath || !taskId || !path.isAbsolute(diskPath)) return false
  const sourceDir = path.dirname(diskPath)
  if (path.basename(sourceDir) !== taskId) return false
  const sourceId = outputPathIdentity(sourceDir)
  if (finalPath && path.isAbsolute(finalPath)) {
    if (sourceId === outputPathIdentity(path.dirname(finalPath))) return false
  }
  if (saveDir && path.isAbsolute(saveDir)) {
    if (sourceId === outputPathIdentity(saveDir)) return false
  }
  return true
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
