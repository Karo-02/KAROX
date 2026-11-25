import { z } from 'zod'

/**
 * KAROX-owned extension protocol (`karox/*` namespace), layered on top of the
 * unchanged MDXP/MBP1 wire (`motrix/*` methods, the `motrix-bridge` discovery
 * app id and the `X-Motrix-Bridge` header are compatibility contracts and must
 * not be renamed).
 *
 * TODO(@karox/bridge-protocol): the shared `packages/bridge-protocol` package
 * is being written in parallel. Until it lands, this file holds the minimal
 * local contract the extension needs. Switch these constants and schemas to the
 * package imports and delete this file's duplicates when it is available.
 */

/** Value of the `product` hint in `GET /discovery` documents served by KAROX. */
export const KAROX_PRODUCT = 'karox'

export const KaroxMethods = {
  /** Request, no params: the peer's KAROX feature and limit advertisement. */
  Capabilities: 'karox/capabilities',
} as const

export const KaroxCapabilitiesSchema = z.object({
  /** Additive protocol revision; breaking changes use new method names. */
  kxp: z.number().int().min(1),
  product: z.literal(KAROX_PRODUCT),
  appVersion: z.string().max(128).catch(''),
  runtime: z.enum(['electron', 'server']),
  features: z
    .object({
      linkOffer: z.boolean().catch(false),
      linksAdd: z.boolean().catch(false),
    })
    .catch({ linkOffer: false, linksAdd: false }),
  /** `unavailable` means the backend cannot watch a system clipboard. */
  clipboardMonitor: z.enum(['active', 'off', 'unavailable']).catch('off'),
  captureFileTypes: z.array(z.string().max(64)).max(512).catch([]),
  limits: z
    .object({
      maxOfferItems: z.number().int().nonnegative().catch(0),
      maxAddItems: z.number().int().nonnegative().catch(0),
    })
    .catch({ maxOfferItems: 0, maxAddItems: 0 }),
})

export type KaroxCapabilities = z.infer<typeof KaroxCapabilitiesSchema>

/**
 * What the extension knows about the connected peer's KAROX extensions:
 * - `karox`: the peer answered `karox/capabilities` with a valid document.
 * - `not-karox`: the peer replied MethodNotFound, so it is an older KAROX or
 *   a non-KAROX MDXP backend; KAROX-only features stay off.
 * - `unknown`: the exchange failed for another reason (timeout, malformed
 *   reply, transport loss); features stay off until the next handshake.
 */
export type KaroxPeerState =
  | { readonly status: 'karox'; readonly capabilities: KaroxCapabilities }
  | { readonly status: 'not-karox' }
  | { readonly status: 'unknown'; readonly reason: string }

/** Feature gates derived from a peer state; everything is off when unknown. */
export function karoxFeatures(state: KaroxPeerState | null): {
  linkOffer: boolean
  linksAdd: boolean
} {
  if (state?.status !== 'karox') return { linkOffer: false, linksAdd: false }
  return { ...state.capabilities.features }
}
