/**
 * KAROX extension protocol version. Integer, additive only: a new optional
 * field or a new method keeps the number; a breaking change ships under NEW
 * method names (both served for one release) and bumps it.
 */
export const KXP_VERSION = 1

/** Product hint carried by `GET /discovery` and `karox/capabilities`. */
export const KAROX_PRODUCT = 'karox'

/** Client → server requests in the KAROX-owned `karox/` namespace. */
export const KaroxMethods = Object.freeze({
  Capabilities: 'karox/capabilities',
  LinksOffer: 'karox/links/offer',
  LinksAdd: 'karox/links/add',
} as const)

export type KaroxMethod = (typeof KaroxMethods)[keyof typeof KaroxMethods]

/** Server → client notifications in the `karox/` namespace. */
export const KaroxNotifications = Object.freeze({
  CapabilitiesChanged: 'karox/capabilitiesChanged',
  LinksSettled: 'karox/links/settled',
} as const)

export type KaroxNotification =
  (typeof KaroxNotifications)[keyof typeof KaroxNotifications]

/**
 * Wire limits. The schemas enforce every one of them, so a peer that exceeds
 * a limit gets JSON-RPC `InvalidParams` before any handler runs.
 */
export const KaroxLimits = Object.freeze({
  /** `karox/links/offer` items per request. */
  maxOfferItems: 2000,
  /** `karox/links/add` items per request. */
  maxAddItems: 50,
  /** UTF-8 bytes of one link, page or referer URL. */
  maxUrlBytes: 8192,
  /** Characters of an item's link text or the page title. */
  maxTextLength: 1024,
  /** Characters of a forwarded `User-Agent`. */
  maxUserAgentLength: 1024,
  /** Distinct cookie hosts per request. */
  maxCookieHosts: 64,
  /** Cookies per host (Chromium's own per-domain cap). */
  maxCookiesPerHost: 180,
  /** Characters of a cookie host. */
  maxHostLength: 253,
  /** `offerId` / `addId` length bounds. */
  minIdLength: 8,
  maxIdLength: 128,
  /** Characters of a `queueId`. */
  maxQueueIdLength: 128,
  /** Entries of `captureFileTypes` (mirrors `app.clipboardFileTypes`). */
  maxCaptureFileTypes: 200,
} as const)
