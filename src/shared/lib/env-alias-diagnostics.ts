import { BRAND } from '@shared/brand'
import { resolveEnvAlias } from './env-alias'

export interface DeprecatedEnvAliasUse {
  suffix: string
  /** The `KAROX_*` name that should be used instead. */
  name: string
  /** The deprecated `MOTRIX_*` name that supplied the value. */
  legacyName: string
}

export interface ShadowedEnvAlias {
  suffix: string
  /** The `KAROX_*` name that wins. */
  name: string
  /** The `MOTRIX_*` name that is ignored because it holds a different value. */
  legacyName: string
}

export interface EnvAliasDiagnostics {
  /** Variables whose value is currently read from the deprecated alias. */
  deprecated: DeprecatedEnvAliasUse[]
  /** Variables set under both names with different values. */
  shadowed: ShadowedEnvAlias[]
}

/**
 * Report which deprecated `MOTRIX_*` aliases are in effect and which are
 * shadowed by a `KAROX_*` form with a different value. Pure: callers log the
 * result. Only names are reported, never values, which may be secrets.
 * An empty string counts as unset, as in `resolveEnvAlias`.
 */
export function inspectEnvAliases(
  env: Readonly<Record<string, string | undefined>>,
  suffixes: readonly string[]
): EnvAliasDiagnostics {
  const deprecated: DeprecatedEnvAliasUse[] = []
  const shadowed: ShadowedEnvAlias[] = []

  for (const suffix of suffixes) {
    const resolved = resolveEnvAlias(env, suffix)
    if (resolved.name === undefined) continue
    const name = `${BRAND.envPrefix}${suffix}`
    const legacyName = `${BRAND.legacyEnvPrefix}${suffix}`

    if (resolved.deprecated) {
      deprecated.push({ suffix, name, legacyName })
      continue
    }

    const legacyValue = env[legacyName]
    if (
      legacyValue !== undefined &&
      legacyValue !== '' &&
      legacyValue !== resolved.value
    ) {
      shadowed.push({ suffix, name, legacyName })
    }
  }

  return { deprecated, shadowed }
}
