import { ElectronTransport } from './electron'
import { HttpWsTransport } from './http-ws'
import { TauriTransport } from './tauri-transport'
import type { Transport } from './types'

function isTauriEnvironment(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  )
}

function createTransport(): Transport {
  if (isTauriEnvironment()) {
    const origin =
      globalThis.location?.origin?.startsWith('http://localhost') ||
      globalThis.location?.origin?.startsWith('http://127.0.0.1')
        ? globalThis.location.origin
        : 'http://127.0.0.1:16800'
    return new TauriTransport(origin)
  }
  if (__MOTRIX_TARGET__ === 'electron') return new ElectronTransport()
  return new HttpWsTransport(globalThis.location?.origin ?? '')
}

export const transport: Transport = createTransport()
export type { Transport } from './types'
