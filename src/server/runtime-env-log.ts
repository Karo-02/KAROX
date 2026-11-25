import type { Logger } from '@core/logger'
import { RUNTIME_ENV_SUFFIXES } from '@shared/constants/runtime-env'
import { inspectEnvAliases } from '@shared/lib/env-alias-diagnostics'

type EnvLogger = Pick<Logger, 'warn'>

/**
 * Log once per deprecated `MOTRIX_*` variable that is currently supplying a
 * value, and once per variable set under both names with different values
 * (the `KAROX_*` form wins). Names only, never values.
 *
 * The shadow warning matters most in the container image, which presets
 * several `KAROX_*` paths: an operator's older `-e MOTRIX_*` setting for one
 * of them is ignored until it is renamed.
 */
export function logRuntimeEnvAliasUsage(
  log: EnvLogger,
  env: Readonly<Record<string, string | undefined>> = process.env
): void {
  const { deprecated, shadowed } = inspectEnvAliases(env, RUNTIME_ENV_SUFFIXES)
  for (const use of deprecated) {
    log.warn(
      { variable: use.legacyName, replacement: use.name },
      `${use.legacyName} is deprecated; use ${use.name} instead`
    )
  }
  for (const shadow of shadowed) {
    log.warn(
      { variable: shadow.legacyName, winner: shadow.name },
      `${shadow.name} and ${shadow.legacyName} are both set with different values; using ${shadow.name} and ignoring ${shadow.legacyName}. Rename ${shadow.legacyName} to ${shadow.name} to change the value`
    )
  }
}
