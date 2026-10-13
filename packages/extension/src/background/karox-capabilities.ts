import { ErrorCodes } from '@motrix/mdxp'
import {
  KaroxCapabilitiesSchema,
  KaroxMethods,
  type KaroxPeerState,
} from '@/shared/karox-protocol'

/** The generic request surface of an MDXP connection, for `karox/*` methods
 * that are not part of the published `@motrix/mdxp` request map. */
export interface RawRequestConnection {
  sendRequest(method: string, params?: unknown): Promise<unknown>
}

export const KAROX_CAPABILITIES_TIMEOUT_MS = 5_000

function errorCode(error: unknown): unknown {
  return (error as { code?: unknown } | null | undefined)?.code
}

/**
 * Ask the peer for its `karox/capabilities`. Never throws: every failure maps
 * to a state so the connection handshake can always complete.
 *
 * MethodNotFound is the documented signal for "not a KAROX peer / older
 * build" and is not an error condition.
 */
export async function requestKaroxCapabilities(
  conn: RawRequestConnection,
  timeoutMs: number = KAROX_CAPABILITIES_TIMEOUT_MS
): Promise<KaroxPeerState> {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error('karox/capabilities timed out')),
        timeoutMs
      )
    })
    const raw = await Promise.race([
      conn.sendRequest(KaroxMethods.Capabilities),
      timeout,
    ])
    const parsed = KaroxCapabilitiesSchema.safeParse(raw)
    if (!parsed.success) {
      return { status: 'unknown', reason: 'malformed karox/capabilities reply' }
    }
    return { status: 'karox', capabilities: parsed.data }
  } catch (error) {
    if (errorCode(error) === ErrorCodes.MethodNotFound) {
      return { status: 'not-karox' }
    }
    return {
      status: 'unknown',
      reason: error instanceof Error ? error.message : 'request failed',
    }
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
}

/** Last peer state per backend (`local` or a remote endpoint id). */
export class KaroxCapabilitiesStore {
  private readonly byBackend = new Map<string, KaroxPeerState>()

  set(backendId: string, state: KaroxPeerState): void {
    this.byBackend.set(backendId, state)
  }

  get(backendId: string): KaroxPeerState | null {
    return this.byBackend.get(backendId) ?? null
  }

  delete(backendId: string): void {
    this.byBackend.delete(backendId)
  }
}
