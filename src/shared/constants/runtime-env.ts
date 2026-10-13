import { BRAND } from '@shared/brand'

/**
 * Registry of the environment-variable suffixes owned by the desktop shell and
 * the host-neutral core. Each is read through `resolveEnvAlias(env, suffix)`,
 * which prefers `KAROX_<suffix>` and falls back to the deprecated
 * `MOTRIX_<suffix>` form.
 *
 * Pure descriptive data. The server shell's suffixes are not registered here
 * yet; the server package adds them when it migrates its readers.
 */
export const RuntimeEnv = {
  /** Absolute Electron user-data directory override (e2e, portable use). */
  USER_DATA: 'USER_DATA',
  /** Absolute bridge persistence directory override. */
  BRIDGE_DATA_DIR: 'BRIDGE_DATA_DIR',
  /** Development override of the native-messaging host binary. */
  BRIDGE_HOST_BIN: 'BRIDGE_HOST_BIN',
  /** Development-only trusted browser-extension ids. */
  DEV_TRUSTED_EXTENSIONS: 'DEV_TRUSTED_EXTENSIONS',
  /** Engine RPC port override for e2e harnesses. */
  RPC_PORT: 'RPC_PORT',
  /** Default save directory override for e2e harnesses. */
  DEFAULT_SAVE_DIR: 'DEFAULT_SAVE_DIR',
  /** Directory of a plugin loaded in development mode. */
  PLUGIN_DEV_PATH: 'PLUGIN_DEV_PATH',
  /** Plugin idle-dispose timeout in milliseconds. */
  PLUGIN_IDLE_DISPOSE_MS: 'PLUGIN_IDLE_DISPOSE_MS',
  /** Enables the development update simulator (`1`). */
  UPDATE_SIMULATOR: 'UPDATE_SIMULATOR',
  /** Seed for the plugin secret store. */
  SECRETS_SEED: 'SECRETS_SEED',
  /** Preferred ffmpeg binary path on desktop. */
  FFMPEG_BIN: 'FFMPEG_BIN',
  /** Fallback ffmpeg binary path. */
  FFMPEG_PATH: 'FFMPEG_PATH',
  /** Absolute path of the finalize-fs sidecar binary. */
  FINALIZE_FS_BIN: 'FINALIZE_FS_BIN',
  /** Dev-server-only macOS window-menu preview (`1`). */
  PREVIEW_MAC_MENU: 'PREVIEW_MAC_MENU',
  /** Deterministic wall-clock for e2e inspector-activity tests. */
  E2E_ACTIVITY_WALL_NOW: 'E2E_ACTIVITY_WALL_NOW',
  /** Deterministic monotonic clock for e2e inspector-activity tests. */
  E2E_ACTIVITY_MONOTONIC_NOW: 'E2E_ACTIVITY_MONOTONIC_NOW',
  /** Makes the inspector-activity query fail after its first call in e2e. */
  E2E_ACTIVITY_FAIL_AFTER_FIRST_QUERY: 'E2E_ACTIVITY_FAIL_AFTER_FIRST_QUERY',
} as const

export type RuntimeEnvSuffix = (typeof RuntimeEnv)[keyof typeof RuntimeEnv]

/** Every registered suffix, for startup diagnostics. */
export const RUNTIME_ENV_SUFFIXES: readonly RuntimeEnvSuffix[] =
  Object.values(RuntimeEnv)

/** Full name of the preferred `KAROX_*` variable, for messages and docs. */
export function runtimeEnvName(suffix: RuntimeEnvSuffix): string {
  return `${BRAND.envPrefix}${suffix}`
}
