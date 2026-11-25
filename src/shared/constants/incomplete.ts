import { BRAND } from '@shared/brand'

/**
 * Suffix appended to the final name of every partial download this app
 * creates (`<finalName>.karox`, with aria2's `<finalName>.karox.aria2`
 * control file next to it). Writers use only this suffix.
 */
export const INCOMPLETE_SUFFIX: string = BRAND.partialSuffix

/**
 * Every suffix a partial download can carry: the current one first, then the
 * Motrix suffix, so tasks started by Motrix (or by earlier builds) keep
 * resuming, finalizing, and cleaning up. Readers accept any of them; no
 * writer emits anything but `INCOMPLETE_SUFFIX`.
 */
export const RECOGNIZED_INCOMPLETE_SUFFIXES: readonly string[] = [
  INCOMPLETE_SUFFIX,
  BRAND.legacyPartialSuffix,
]

/**
 * UTF-8 size of the longest recognized suffix. Final-name budgets reserve
 * this much so a name that fits under one suffix fits under every one.
 */
export const MAX_INCOMPLETE_SUFFIX_BYTES = Math.max(
  ...RECOGNIZED_INCOMPLETE_SUFFIXES.map(
    (suffix) => new TextEncoder().encode(suffix).length
  )
)

/**
 * The recognized incomplete suffix `path` ends with, or `null`. Matching is
 * case-sensitive, like the suffixes the app and Motrix write. When several
 * suffixes match, the longest wins.
 */
export function incompleteSuffixOf(path: string): string | null {
  let match: string | null = null
  for (const suffix of RECOGNIZED_INCOMPLETE_SUFFIXES) {
    if (path.endsWith(suffix) && suffix.length > (match?.length ?? 0)) {
      match = suffix
    }
  }
  return match
}

export const MAX_DEDUP_ATTEMPTS = 9999
