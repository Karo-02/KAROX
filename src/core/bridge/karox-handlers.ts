import {
  KAROX_PRODUCT,
  type KaroxCapabilities,
  KaroxCapabilitiesParamsSchema,
  type KaroxClipboardMonitor,
  KaroxLimits,
  type KaroxLinksAddParams,
  KaroxLinksAddParamsSchema,
  type KaroxLinksAddResult,
  KaroxLinksAddResultSchema,
  type KaroxLinksOfferParams,
  KaroxLinksOfferParamsSchema,
  type KaroxLinksOfferResult,
  KaroxLinksOfferResultSchema,
  type KaroxLinksSettledParams,
  KaroxLinksSettledParamsSchema,
  KaroxMethods,
  KaroxNotifications,
  KXP_VERSION,
} from '@karox/bridge-protocol'
import { ErrorCodes, makeMdxpError } from '@motrix/mdxp'
import { type ClientIdentity, clientKey } from '@shared/protocol/bridge'
import { Events } from '@shared/protocol/events'
import type { BridgeConnection } from './bridge-connection'
import type { BridgeEventBus } from './bridge-event-bus'
import { IdempotencyCache } from './idempotency-cache'
import type { MdxpDispatcher } from './mdxp-dispatcher'
import type { MdxpSessionContext } from './mdxp-session-context'

/** The two settings `karox/capabilities` mirrors. */
export interface KaroxClipboardSettings {
  readonly clipboardMonitoring: boolean
  readonly clipboardFileTypes: readonly string[]
}

/**
 * Where the capability snapshot reads its clipboard settings from, and how it
 * learns that they changed. `subscribe` fires only when one of the two
 * mirrored values actually changed and returns its own unsubscribe.
 */
export interface KaroxSettingsSource {
  get(): KaroxClipboardSettings
  subscribe(listener: () => void): () => void
}

/** Per-request context handed to the shell-supplied link handlers. */
export interface KaroxRequestContext {
  /** `${browser}:${extensionId}` of the calling extension session. Stable
   *  across reconnects of the same extension within one bridge runtime. */
  readonly sessionKey: string
  readonly identity: ClientIdentity & { kind: 'extension' }
  /**
   * Publish `karox/links/settled` to this extension (best effort: delivered
   * only if the extension is connected when called). Throws a `TypeError`
   * synchronously for a payload that violates the wire schema — that is a
   * caller bug, never a peer condition.
   */
  notifySettled(params: KaroxLinksSettledParams): void
}

/**
 * Show the app-side link picker for an extension batch. Resolve as soon as
 * the batch is queued (never after the user decides); reject with
 * `makeKaroxBusyError()` when saturated. Retransmits of the same `offerId`
 * from the same extension never reach the handler twice while the first
 * call is pending or after it succeeded.
 */
export type KaroxLinkOfferHandler = (
  params: KaroxLinksOfferParams,
  ctx: KaroxRequestContext
) => Promise<KaroxLinksOfferResult>

/** Add links without a picker (the extension's single-link copy prompt).
 *  `addId` is deduplicated exactly like `offerId`. */
export type KaroxLinksAddHandler = (
  params: KaroxLinksAddParams,
  ctx: KaroxRequestContext
) => Promise<KaroxLinksAddResult>

/** The pluggable part of the `karox/*` surface. Each handler that is present
 *  registers its method AND turns on the matching capability flag. */
export interface KaroxLinkHandlers {
  readonly linkOffer?: KaroxLinkOfferHandler
  readonly linksAdd?: KaroxLinksAddHandler
}

export interface KaroxMethodDeps extends KaroxLinkHandlers {
  readonly settings: KaroxSettingsSource
  /** False for a shell with no clipboard monitor at all (the server). Then
   *  `clipboardMonitor` is `unavailable` whatever the setting says. */
  readonly clipboardMonitorAvailable: boolean
  /** Where `ctx.notifySettled` publishes. */
  readonly bus: Pick<BridgeEventBus, 'emitKaroxLinksSettled'>
}

/** Facts the server owns, read lazily so capability flags always match the
 *  methods actually registered. */
export interface KaroxServerFacts {
  readonly appVersion: string
  readonly runtime: 'electron' | 'server'
  has(method: string): boolean
}

export function buildKaroxCapabilities(
  facts: KaroxServerFacts,
  deps: Pick<KaroxMethodDeps, 'settings' | 'clipboardMonitorAvailable'>
): KaroxCapabilities {
  const settings = deps.settings.get()
  const clipboardMonitor: KaroxClipboardMonitor =
    !deps.clipboardMonitorAvailable
      ? 'unavailable'
      : settings.clipboardMonitoring
        ? 'active'
        : 'off'
  return {
    kxp: KXP_VERSION,
    product: KAROX_PRODUCT,
    appVersion: facts.appVersion,
    runtime: facts.runtime,
    features: {
      linkOffer: facts.has(KaroxMethods.LinksOffer),
      linksAdd: facts.has(KaroxMethods.LinksAdd),
    },
    clipboardMonitor,
    captureFileTypes: [...settings.clipboardFileTypes],
    limits: {
      maxOfferItems: KaroxLimits.maxOfferItems,
      maxAddItems: KaroxLimits.maxAddItems,
    },
  }
}

function karoxContext(
  ctx: MdxpSessionContext,
  bus: KaroxMethodDeps['bus']
): KaroxRequestContext {
  const identity = ctx.identity
  // The methods are wired only on the extension WebSocket, so this is defence
  // in depth: a future transport that synthesized another principal must not
  // reach a handler that keys state and notifications by extension session.
  if (identity.kind !== 'extension') {
    throw makeMdxpError(
      ErrorCodes.PermissionDenied,
      'karox methods require an extension session'
    )
  }
  const sessionKey = clientKey(identity)
  return {
    sessionKey,
    identity,
    notifySettled: (params) => {
      const parsed = KaroxLinksSettledParamsSchema.safeParse(params)
      if (!parsed.success) {
        throw new TypeError(
          `invalid ${KaroxNotifications.LinksSettled} payload: ${parsed.error.message}`
        )
      }
      bus.emitKaroxLinksSettled({ sessionKey, params: parsed.data })
    },
  }
}

/** Validate what a shell handler returned before it reaches the wire, so a
 *  handler bug surfaces as `InternalError` rather than a malformed result. */
function checkedResult<T>(
  schema: { safeParse(value: unknown): { success: boolean; data?: T } },
  method: string,
  value: unknown
): T {
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    throw makeMdxpError(
      ErrorCodes.InternalError,
      `${method} handler returned an invalid result`
    )
  }
  return parsed.data as T
}

/**
 * Register the `karox/*` request methods on the dispatcher.
 * `karox/capabilities` is always registered; `karox/links/offer` and
 * `karox/links/add` only when the composition supplies their handlers.
 * Exposure is decided by the server's wiring (extension WebSocket only), not
 * here.
 */
export function registerKaroxHandlers(
  dispatcher: MdxpDispatcher,
  facts: KaroxServerFacts,
  deps: KaroxMethodDeps
): void {
  dispatcher.register(
    KaroxMethods.Capabilities,
    KaroxCapabilitiesParamsSchema,
    () => buildKaroxCapabilities(facts, deps)
  )

  const offer = deps.linkOffer
  if (offer) {
    // Keyed by extension identity + offerId: a retransmit after a lost
    // response or a reconnect gets the original batch instead of a second
    // picker. A rejection (e.g. busy) is evicted, so a retry re-executes.
    const offers = new IdempotencyCache<KaroxLinksOfferResult>()
    dispatcher.register(
      KaroxMethods.LinksOffer,
      KaroxLinksOfferParamsSchema,
      (params, ctx) => {
        const karoxCtx = karoxContext(ctx, deps.bus)
        return offers.run(
          `${karoxCtx.sessionKey}\u0000${params.offerId}`,
          async () =>
            checkedResult(
              KaroxLinksOfferResultSchema,
              KaroxMethods.LinksOffer,
              await offer(params, karoxCtx)
            )
        )
      }
    )
  }

  const add = deps.linksAdd
  if (add) {
    const adds = new IdempotencyCache<KaroxLinksAddResult>()
    dispatcher.register(
      KaroxMethods.LinksAdd,
      KaroxLinksAddParamsSchema,
      (params, ctx) => {
        const karoxCtx = karoxContext(ctx, deps.bus)
        return adds.run(
          `${karoxCtx.sessionKey}\u0000${params.addId}`,
          async () =>
            checkedResult(
              KaroxLinksAddResultSchema,
              KaroxMethods.LinksAdd,
              await add(params, karoxCtx)
            )
        )
      }
    )
  }
}

/**
 * A settings source over the core `EventBus`'s `Events.SettingsChanged`
 * (`{ old, updated }` full-settings payload, as both shells emit it).
 */
export function createKaroxSettingsSource(deps: {
  eventBus: {
    on(event: string, listener: (payload: unknown) => void): unknown
    off(event: string, listener: (payload: unknown) => void): unknown
  }
  getAppSettings: () => KaroxClipboardSettings
}): KaroxSettingsSource {
  return {
    get: () => deps.getAppSettings(),
    subscribe(listener) {
      const onSettingsChanged = (payload: unknown) => {
        const { old, updated } = (payload ?? {}) as {
          old?: { app?: Partial<KaroxClipboardSettings> }
          updated?: { app?: Partial<KaroxClipboardSettings> }
        }
        if (clipboardSettingsChanged(old?.app, updated?.app)) listener()
      }
      deps.eventBus.on(Events.SettingsChanged, onSettingsChanged)
      return () => deps.eventBus.off(Events.SettingsChanged, onSettingsChanged)
    },
  }
}

function clipboardSettingsChanged(
  old: Partial<KaroxClipboardSettings> | undefined,
  updated: Partial<KaroxClipboardSettings> | undefined
): boolean {
  if (old?.clipboardMonitoring !== updated?.clipboardMonitoring) return true
  const a = old?.clipboardFileTypes ?? []
  const b = updated?.clipboardFileTypes ?? []
  return a.length !== b.length || a.some((type, i) => type !== b[i])
}

/**
 * What a shell's composition root hands its bridge bootstrap for the KAROX
 * surface. `linkHandlers` stays undefined until a link-batch coordinator is
 * composed; the capabilities then report both link features as false.
 */
export interface KaroxShellOptions {
  readonly getAppSettings: () => KaroxClipboardSettings
  readonly linkHandlers?: KaroxLinkHandlers
}

/** Reported by a bootstrap whose caller passed no `KaroxShellOptions`
 *  (isolated tests): no monitoring, no capture types. */
export const KAROX_UNCONFIGURED_SETTINGS: KaroxClipboardSettings =
  Object.freeze({ clipboardMonitoring: false, clipboardFileTypes: [] })

/** The slice of `WebSocketBridgeServer` the notification fan-out needs. */
export interface KaroxNotificationTarget {
  iterSessions(): Iterable<{ conn: BridgeConnection }>
  getSession(sessionKey: string): { conn: BridgeConnection } | undefined
  getKaroxCapabilities(): KaroxCapabilities | null
}

/**
 * Shell-side delivery of the `karox/*` notifications. Settings changes are
 * published on the bridge bus as `KaroxCapabilitiesChanged`; the bus events
 * are then sent to ready, authorized extension sessions only. Returns the
 * detach function; call it on bridge shutdown.
 */
export function attachKaroxNotifications(args: {
  server: KaroxNotificationTarget
  bus: BridgeEventBus
  settings: KaroxSettingsSource
}): () => void {
  const { server, bus } = args
  const onCapabilities = (capabilities: KaroxCapabilities) => {
    for (const session of server.iterSessions()) {
      const { conn } = session
      if (!conn.isReady() || !conn.isAuthorized()) continue
      conn.sendExtensionNotification(
        KaroxNotifications.CapabilitiesChanged,
        capabilities
      )
    }
  }
  const onSettled = ({
    sessionKey,
    params,
  }: {
    sessionKey: string
    params: KaroxLinksSettledParams
  }) => {
    const conn = server.getSession(sessionKey)?.conn
    if (!conn?.isAuthorized()) return
    conn.sendExtensionNotification(KaroxNotifications.LinksSettled, params)
  }
  bus.on('KaroxCapabilitiesChanged', onCapabilities)
  bus.on('KaroxLinksSettled', onSettled)
  const unsubscribe = args.settings.subscribe(() => {
    const capabilities = server.getKaroxCapabilities()
    if (capabilities !== null) bus.emitKaroxCapabilitiesChanged(capabilities)
  })
  return () => {
    unsubscribe()
    bus.off('KaroxCapabilitiesChanged', onCapabilities)
    bus.off('KaroxLinksSettled', onSettled)
  }
}
