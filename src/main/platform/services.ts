import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { BRAND } from '@shared/brand'
import { RuntimeEnv, runtimeEnvName } from '@shared/constants/runtime-env'
import { resolveEnvAlias } from '@shared/lib/env-alias'
import { aria2BinaryName } from '@shared/platform/aria2'
import { type PlatformServices, RunHost } from '@shared/platform/services'
import { app } from 'electron'
import {
  type DistributionContext,
  resolveDistributionContext,
} from './distribution-context'

export function createElectronPlatformServices(
  distributionContext: DistributionContext = resolveDistributionContext({
    platform: process.platform,
    isPackaged: app.isPackaged,
    windowsStore: process.windowsStore,
  })
): PlatformServices {
  const isDev = !app.isPackaged
  const userDataOverride = resolveEnvAlias(
    process.env,
    RuntimeEnv.USER_DATA
  ).value
  const userDataEnvName = runtimeEnvName(RuntimeEnv.USER_DATA)
  const bridgeDataEnvName = runtimeEnvName(RuntimeEnv.BRIDGE_DATA_DIR)
  const { isWindowsPackage } = distributionContext
  const dataPaths = process.platform === 'win32' ? path.win32 : path
  if (isWindowsPackage && userDataOverride) {
    throw new Error(`${userDataEnvName} is unsupported for Windows packages`)
  }
  if (
    isWindowsPackage &&
    resolveEnvAlias(process.env, RuntimeEnv.BRIDGE_DATA_DIR).value
  ) {
    // Bridge credentials and discovery state must share the isolated profile.
    // Reject this before any persistent consumer can reopen a direct profile.
    throw new Error(`${bridgeDataEnvName} is unsupported for Windows packages`)
  }

  // The profile directory is pinned from the brand instead of derived from
  // package metadata, so every build of the app agrees on one location:
  // <appData>/KAROX, <appData>/KAROX-dev when unpackaged, and
  // <appData>/KAROX-Store for Windows packages. Always resolve AppData through
  // Electron so Windows controls its package mapping, and never consult or
  // migrate the direct-install profile in package mode.
  let userDataDir: string
  if (userDataOverride) {
    userDataDir = userDataOverride
  } else {
    const profileName = isWindowsPackage
      ? `${BRAND.productName}-Store`
      : isDev
        ? `${BRAND.productName}-dev`
        : BRAND.productName
    userDataDir = dataPaths.join(app.getPath('appData'), profileName)
  }

  // Resolve this before any persistent service or the single-instance lock.
  // Electron requires an existing absolute directory for app.setPath().
  if (!dataPaths.isAbsolute(userDataDir)) {
    throw new Error(
      userDataOverride
        ? `${userDataEnvName} must be an absolute path`
        : isWindowsPackage
          ? 'Windows package AppData must be an absolute path'
          : 'The application data directory must be an absolute path'
    )
  }
  mkdirSync(userDataDir, { recursive: true })
  app.setPath('userData', userDataDir)
  app.setPath('sessionData', userDataDir)

  const projectRoot = isDev ? path.resolve(__dirname, '..', '..') : ''
  const extraDir = isDev
    ? path.join(projectRoot, 'extra')
    : path.join(process.resourcesPath, 'extra')

  return {
    host: RunHost.Electron,
    userDataDir,
    extraResourceDir: extraDir,
    aria2BinaryPath: path.join(
      extraDir,
      process.platform,
      process.arch,
      aria2BinaryName(process.platform)
    ),
    isDev,
  }
}
