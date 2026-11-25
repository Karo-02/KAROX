import { BRAND } from '@shared/brand'

export interface EnvAliasResolution {
  /** Value of the variable that won, or `undefined` when neither is set. */
  value: string | undefined
  /** Full name of the variable that supplied `value`, for diagnostics. */
  name: string | undefined
  /** True when `value` came from the deprecated `MOTRIX_*` alias. */
  deprecated: boolean
}

const SUFFIX_RE = /^[A-Z0-9][A-Z0-9_]*$/

/**
 * Read a runtime environment variable by suffix, preferring `KAROX_<suffix>`
 * and falling back to the deprecated `MOTRIX_<suffix>` alias.
 *
 * An empty string counts as unset, matching the existing `MOTRIX_*` readers
 * that test truthiness (`if (value)`, `value || fallback`, `length > 0`):
 * `KAROX_X=""` therefore does not shadow `MOTRIX_X`, and when both are empty
 * the result is unset. Values are otherwise returned verbatim; callers that
 * trim or parse keep doing so. Readers that currently use `??` and would
 * accept `""` change only for that empty-string case when migrated.
 *
 * @throws TypeError when `suffix` is not an upper-case variable suffix or
 * already carries a brand prefix — a programming error, not user input.
 */
export function resolveEnvAlias(
  env: Readonly<Record<string, string | undefined>>,
  suffix: string
): EnvAliasResolution {
  if (
    !SUFFIX_RE.test(suffix) ||
    suffix.startsWith(BRAND.envPrefix) ||
    suffix.startsWith(BRAND.legacyEnvPrefix)
  ) {
    throw new TypeError(`Invalid environment variable suffix: ${suffix}`)
  }

  const name = `${BRAND.envPrefix}${suffix}`
  const value = env[name]
  if (value !== undefined && value !== '') {
    return { value, name, deprecated: false }
  }

  const legacyName = `${BRAND.legacyEnvPrefix}${suffix}`
  const legacyValue = env[legacyName]
  if (legacyValue !== undefined && legacyValue !== '') {
    return { value: legacyValue, name: legacyName, deprecated: true }
  }

  return { value: undefined, name: undefined, deprecated: false }
}
