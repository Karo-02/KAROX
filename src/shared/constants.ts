import { BRAND } from './brand'

export const APP_NAME = BRAND.productName
export const APP_ID = BRAND.appId
export const DEFAULT_SAVE_DIR = 'Downloads'
/**
 * Default aria2 RPC port, shared with Motrix. A side-by-side Motrix that holds
 * it is never reused or hijacked: `EngineSupervisor.start()` checks the port
 * before spawning, enters `Failed` with `PortInUse`, and emits `PortConflict`.
 * The diagnostics dialog then recommends `SwitchPort` (the next free port,
 * persisted), or `ForceTerminate` only for a verified KAROX orphan. Nothing
 * switches ports silently, so a configured or published port (a Docker
 * mapping, an external RPC client) is never changed behind the user's back.
 * A persisted `rpcPort` always wins over this default, which is also why
 * migrated Motrix settings keep their port.
 */
export const ENGINE_RPC_PORT = 16800
export const ENGINE_RPC_SECRET = 'motrix-secret'

export enum RunMode {
  Standard = 1,
  TrayOnly = 2,
  HideTray = 3,
}
