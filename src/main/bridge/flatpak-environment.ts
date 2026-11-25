import { BRAND } from '@shared/brand'
import type { Platform } from './native-messaging-installer'

/**
 * The KAROX Flatpak application id. Flatpak file names, the manifest
 * `app-id`, and runtime detection all derive from `BRAND.flatpakId`; a
 * side-by-side Motrix Flatpak (`app.motrix.native`) is never treated as ours.
 */
export const KAROX_FLATPAK_ID = BRAND.flatpakId

export interface FlatpakEnvironmentOptions {
  platform: Platform
  isPackaged: boolean
  env: NodeJS.ProcessEnv
}

/**
 * A host browser cannot execute an `/app/...` path from the Flatpak sandbox.
 * Treat Native Messaging registration as externally managed so the app
 * neither installs a broken host path nor removes a future companion's
 * host-side manifest.
 */
export function isPackagedLinuxFlatpak(
  options: FlatpakEnvironmentOptions
): boolean {
  return (
    options.platform === 'linux' &&
    options.isPackaged &&
    options.env.FLATPAK_ID === KAROX_FLATPAK_ID
  )
}
