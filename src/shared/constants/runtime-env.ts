import { BRAND } from '@shared/brand'

/**
 * Registry of the environment-variable suffixes owned by the desktop shell, the
 * host-neutral core, and the Node/Web server shell. Each is read through
 * `resolveEnvAlias(env, suffix)`, which prefers `KAROX_<suffix>` and falls back
 * to the deprecated `MOTRIX_<suffix>` form.
 *
 * Pure descriptive data.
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

  // ── Node/Web server shell ───────────────────────────────────────────
  /** Server data directory (settings, database, aria2 state). */
  DATA_DIR: 'DATA_DIR',
  /** Server temporary directory; defaults to `<DATA_DIR>/tmp`. */
  TEMP_DIR: 'TEMP_DIR',
  /** Directory holding the bundled `aria2.conf` and engine resources. */
  EXTRA_DIR: 'EXTRA_DIR',
  /** Absolute path of the aria2 binary. */
  ARIA2_BIN: 'ARIA2_BIN',
  /** Server plugin installation directory. */
  PLUGIN_DIR: 'PLUGIN_DIR',
  /** Server directory of builtin plugins. */
  BUILTIN_PLUGIN_DIR: 'BUILTIN_PLUGIN_DIR',
  /** Path-delimited directories plugin imports may read from. */
  PLUGIN_IMPORT_DIRS: 'PLUGIN_IMPORT_DIRS',
  /** Plugin sources installed at server startup. */
  PLUGIN_INSTALL_URLS: 'PLUGIN_INSTALL_URLS',
  /** Allows plugins without an install record (`true`/`false`/`1`/`0`). */
  ALLOW_UNMANAGED_PLUGINS: 'ALLOW_UNMANAGED_PLUGINS',
  /** Path-delimited roots downloads may be saved under. */
  ALLOWED_SAVE_DIRS: 'ALLOWED_SAVE_DIRS',
  /** Operator (machine-owner) token for the server control plane. */
  OPERATOR_TOKEN: 'OPERATOR_TOKEN',
  /** Externally reachable operator Web URL. */
  PUBLIC_URL: 'PUBLIC_URL',
  /** Opt-in flag for the remote browser-extension surface. */
  REMOTE_EXTENSION_ENABLED: 'REMOTE_EXTENSION_ENABLED',
  /** Public WebSocket base URL advertised for the remote extension. */
  REMOTE_EXTENSION_PUBLIC_URL: 'REMOTE_EXTENSION_PUBLIC_URL',
  /** Consent flag to advertise an HTTP (non-TLS) operator URL. */
  ALLOW_INSECURE_OPERATOR_HTTP: 'ALLOW_INSECURE_OPERATOR_HTTP',
  /** Bind host of the MDXP bridge listener. */
  MDXP_HOST: 'MDXP_HOST',
  /** Bind port of the MDXP bridge listener. */
  MDXP_PORT: 'MDXP_PORT',
  /** Lets the aria2 RPC listener bind all interfaces (`true`/`false`). */
  ARIA2_RPC_LISTEN_ALL: 'ARIA2_RPC_LISTEN_ALL',
  /** Torrent upload body limit in MiB (2-64). */
  TORRENT_BODY_LIMIT_MIB: 'TORRENT_BODY_LIMIT_MIB',
  /** Host language used when the stored setting does not choose one. */
  HOST_LANGUAGE: 'HOST_LANGUAGE',
  /** Directory of the built Web renderer assets. */
  RENDERER_DIR: 'RENDERER_DIR',
  /** Overrides the application version reported by the server. */
  APP_VERSION: 'APP_VERSION',
} as const

export type RuntimeEnvSuffix = (typeof RuntimeEnv)[keyof typeof RuntimeEnv]

/** Every registered suffix, for startup diagnostics. */
export const RUNTIME_ENV_SUFFIXES: readonly RuntimeEnvSuffix[] =
  Object.values(RuntimeEnv)

/** Full name of the preferred `KAROX_*` variable, for messages and docs. */
export function runtimeEnvName(suffix: RuntimeEnvSuffix): string {
  return `${BRAND.envPrefix}${suffix}`
}
