import { Commands } from '@shared/protocol/commands'
import type { EventChannel } from '@shared/protocol/events'
import { HttpWsTransport, type HttpWsOptions } from './http-ws'
import type {
  AnyChannel,
  EventListener,
  Transport,
  TransportConnectionListener,
  TransportConnectionState,
} from './types'

export interface TauriTransportOptions extends HttpWsOptions {
  platform?: NodeJS.Platform
  isAddTaskWindow?: boolean
}

export class TauriTransport implements Transport {
  readonly platform: NodeJS.Platform
  private readonly httpWs: HttpWsTransport
  private readonly isAddTask: boolean

  constructor(baseUrl: string, opts: TauriTransportOptions = {}) {
    this.platform = opts.platform ?? 'win32'
    this.isAddTask =
      opts.isAddTaskWindow ??
      (typeof window !== 'undefined' &&
        (window.location.hash.includes('add-task') ||
          window.location.search.includes('w=add-task')))
    this.httpWs = new HttpWsTransport(baseUrl, opts)
  }

  async invoke(channel: AnyChannel, ...args: unknown[]): Promise<unknown> {
    if (channel === Commands.CloseCurrentWindow) {
      if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
        // biome-ignore lint/suspicious/noExplicitAny: dynamic tauri invoke
        const tauriInvoke = (window as any).__TAURI_INTERNALS__?.invoke
        if (typeof tauriInvoke === 'function' && this.isAddTask) {
          await tauriInvoke('hide_add_task')
          return { ok: true }
        }
      }
    }
    return this.httpWs.invoke(channel, ...args)
  }

  on(channel: EventChannel, cb: EventListener): void {
    this.httpWs.on(channel, cb)
  }

  off(channel: EventChannel, cb: EventListener): void {
    this.httpWs.off(channel, cb)
  }

  getConnectionState(): TransportConnectionState {
    return this.httpWs.getConnectionState()
  }

  onConnectionChange(cb: TransportConnectionListener): () => void {
    return this.httpWs.onConnectionChange(cb)
  }
}
