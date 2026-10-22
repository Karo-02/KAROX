import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { RuntimeEnv, runtimeEnvName } from '@shared/constants/runtime-env'
import { resolveEnvAlias } from '@shared/lib/env-alias'
import { aria2BinaryName } from '@shared/platform/aria2'
import type { PlatformServices } from '@shared/platform/services'
import { RunHost } from '@shared/platform/services'

/** A built-in default that was replaced by an existing legacy Motrix one. */
export interface LegacyDefaultFallback {
  /** Which default was replaced. */
  kind: 'data directory' | 'extra resource directory'
  /** The legacy Motrix default that is being used. */
  legacyPath: string
  /** The KAROX default that does not exist. */
  preferredPath: string
  /** Environment variable that pins the location explicitly. */
  envName: string
}

export interface NodeServicesOptions {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  arch?: string
  homedir?: () => string
  moduleUrl?: string
  /** Existence probe for the legacy-default fallback; defaults to `existsSync`. */
  pathExists?: (candidate: string) => boolean
  /** Called once per built-in default replaced by an existing legacy default. */
  onLegacyDefault?: (fallback: LegacyDefaultFallback) => void
}

const USER_DIR_NAME = 'karox-server'
const LEGACY_USER_DIR_NAME = 'motrix-turbo-server'
const LINUX_DATA_DIR = '/var/lib/karox'
const LEGACY_LINUX_DATA_DIR = '/var/lib/motrix'
const LINUX_EXTRA_DIR = '/usr/share/karox/extra'
const LEGACY_LINUX_EXTRA_DIR = '/usr/share/motrix/extra'

function defaultUserDataDir(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  home: string,
  dirName: string,
  linuxDir: string
): string {
  if (platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', dirName)
  }
  if (platform === 'win32') {
    return path.join(env.APPDATA ?? home, dirName)
  }
  return linuxDir
}

function defaultExtraResourceDir(
  platform: NodeJS.Platform,
  moduleUrl: string
): string {
  if (platform !== 'darwin' && platform !== 'win32') {
    return LINUX_EXTRA_DIR
  }
  // Resolve relative to the executing module (dist/server/index.mjs in prod).
  const here = path.dirname(fileURLToPath(moduleUrl))
  return path.resolve(here, '..', '..', 'extra')
}

function defaultAria2Path(
  platform: NodeJS.Platform,
  arch: string,
  extraResourceDir: string
): string {
  if (platform !== 'darwin' && platform !== 'win32') {
    return '/usr/bin/aria2c'
  }
  return path.join(extraResourceDir, platform, arch, aria2BinaryName(platform))
}

export function createNodePlatformServices(
  opts: NodeServicesOptions = {}
): PlatformServices {
  const env = opts.env ?? process.env
  const platform = opts.platform ?? process.platform
  const arch = opts.arch ?? process.arch
  const homedir = opts.homedir ?? os.homedir
  const moduleUrl = opts.moduleUrl ?? import.meta.url
  const home = homedir()

  const pathExists = opts.pathExists ?? existsSync
  const dataDirOverride = resolveEnvAlias(env, RuntimeEnv.DATA_DIR).value
  const extraDirOverride = resolveEnvAlias(env, RuntimeEnv.EXTRA_DIR).value

  // Existing Motrix Server installs keep working without configuration: when
  // the KAROX default location is absent but the legacy Motrix one exists, the
  // legacy one is used and reported. A pinned location is never second-guessed.
  let userDataDir = dataDirOverride
  if (userDataDir === undefined) {
    userDataDir = defaultUserDataDir(
      platform,
      env,
      home,
      USER_DIR_NAME,
      LINUX_DATA_DIR
    )
    const legacy = defaultUserDataDir(
      platform,
      env,
      home,
      LEGACY_USER_DIR_NAME,
      LEGACY_LINUX_DATA_DIR
    )
    if (!pathExists(userDataDir) && pathExists(legacy)) {
      opts.onLegacyDefault?.({
        kind: 'data directory',
        legacyPath: legacy,
        preferredPath: userDataDir,
        envName: runtimeEnvName(RuntimeEnv.DATA_DIR),
      })
      userDataDir = legacy
    }
  }

  let extraResourceDir = extraDirOverride
  if (extraResourceDir === undefined) {
    extraResourceDir = defaultExtraResourceDir(platform, moduleUrl)
    if (
      platform !== 'darwin' &&
      platform !== 'win32' &&
      !pathExists(extraResourceDir) &&
      pathExists(LEGACY_LINUX_EXTRA_DIR)
    ) {
      opts.onLegacyDefault?.({
        kind: 'extra resource directory',
        legacyPath: LEGACY_LINUX_EXTRA_DIR,
        preferredPath: extraResourceDir,
        envName: runtimeEnvName(RuntimeEnv.EXTRA_DIR),
      })
      extraResourceDir = LEGACY_LINUX_EXTRA_DIR
    }
  }

  const aria2BinaryPath =
    resolveEnvAlias(env, RuntimeEnv.ARIA2_BIN).value ??
    defaultAria2Path(platform, arch, extraResourceDir)
  const isDev = env.NODE_ENV === 'development'

  return {
    host: RunHost.Node,
    userDataDir,
    extraResourceDir,
    aria2BinaryPath,
    isDev,
  }
}
