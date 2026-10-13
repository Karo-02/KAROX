import { BRAND } from './brand'

export const APP_NAME = BRAND.productName
export const APP_ID = BRAND.appId
export const DEFAULT_SAVE_DIR = 'Downloads'
export const ENGINE_RPC_PORT = 16800
export const ENGINE_RPC_SECRET = 'motrix-secret'

export enum RunMode {
  Standard = 1,
  TrayOnly = 2,
  HideTray = 3,
}
