import { BRAND } from './brand'

export const APP_NAME = BRAND.productName
export const APP_ID = BRAND.appId
/**
 * Application id shipped by Motrix installs. Windows shortcuts created by the
 * installer carry it as their AppUserModelId (electron-builder `appId`), so
 * runtime registrations must keep using it until installs are migrated.
 * TODO(rebrand WP-A/WP-D): retire once the installer appId and the profile
 * migration move to `APP_ID`.
 */
export const LEGACY_APP_ID = BRAND.legacyAppId
export const DEFAULT_SAVE_DIR = 'Downloads'
export const ENGINE_RPC_PORT = 16800
export const ENGINE_RPC_SECRET = 'motrix-secret'

export enum RunMode {
  Standard = 1,
  TrayOnly = 2,
  HideTray = 3,
}
