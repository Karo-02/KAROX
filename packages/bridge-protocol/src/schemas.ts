import { CookieSchema } from '@motrix/mdxp'
import { z } from 'zod'
import { KAROX_PRODUCT, KaroxLimits } from './constants'

const LINK_PROTOCOLS = new Set(['http:', 'https:', 'ftp:'])
const REFERER_PROTOCOLS = new Set(['http:', 'https:'])
const MAGNET_PREFIX = /^magnet:\?/i
const MAGNET_EXACT_TOPIC = /(?:^magnet:\?|&)xt=urn:/i
/** Visible ASCII only: no whitespace, no control characters, no Unicode. */
const OPAQUE_ID = /^[\x21-\x7e]+$/
const COOKIE_HOST = /^[A-Za-z0-9._:[\]-]+$/
const CAPTURE_FILE_TYPE = /^[a-z0-9]{1,10}$/

const utf8 = new TextEncoder()

/** Rejects ASCII whitespace/control characters and C1 controls anywhere in
 *  the string. `new URL()` would silently trim or percent-encode them, which
 *  would let two different wire strings name the same resource. */
function hasControlOrSpace(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x20 || (code >= 0x7f && code <= 0x9f)) return true
  }
  return false
}

function withinUrlBytes(value: string): boolean {
  // Cheap pre-check: every UTF-16 unit is at least one UTF-8 byte.
  if (value.length > KaroxLimits.maxUrlBytes) return false
  return utf8.encode(value).length <= KaroxLimits.maxUrlBytes
}

function isUrlWithProtocol(value: string, protocols: Set<string>): boolean {
  if (hasControlOrSpace(value) || !withinUrlBytes(value)) return false
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return false
  }
  return protocols.has(parsed.protocol) && parsed.hostname !== ''
}

/**
 * A link KAROX may download: `http:`, `https:` or `ftp:` with a host, or a
 * `magnet:?` URI carrying an exact topic (`xt=urn:`), at most
 * {@link KaroxLimits.maxUrlBytes} UTF-8 bytes, with no whitespace or control
 * characters.
 */
export function isKaroxLinkUrl(value: string): boolean {
  if (MAGNET_PREFIX.test(value)) {
    return (
      !hasControlOrSpace(value) &&
      withinUrlBytes(value) &&
      MAGNET_EXACT_TOPIC.test(value)
    )
  }
  return isUrlWithProtocol(value, LINK_PROTOCOLS)
}

/** An `http:`/`https:` URL usable as a page or `Referer` URL. */
export function isKaroxRefererUrl(value: string): boolean {
  return isUrlWithProtocol(value, REFERER_PROTOCOLS)
}

export const KaroxLinkUrlSchema = z
  .string()
  .max(KaroxLimits.maxUrlBytes)
  .refine(isKaroxLinkUrl, {
    message: `URL must be http, https, ftp or magnet and at most ${KaroxLimits.maxUrlBytes} bytes`,
  })

export const KaroxRefererUrlSchema = z
  .string()
  .max(KaroxLimits.maxUrlBytes)
  .refine(isKaroxRefererUrl, {
    message: `URL must be http or https and at most ${KaroxLimits.maxUrlBytes} bytes`,
  })

/** `offerId` / `addId`: an opaque client-chosen retransmit key. */
export const KaroxRequestIdSchema = z
  .string()
  .min(KaroxLimits.minIdLength)
  .max(KaroxLimits.maxIdLength)
  .regex(OPAQUE_ID, 'id must be visible ASCII')

const LinkTextSchema = z.string().max(KaroxLimits.maxTextLength)
const UserAgentSchema = z.string().min(1).max(KaroxLimits.maxUserAgentLength)

/**
 * Cookies the extension forwards for the links' hosts, grouped per host and
 * reusing MDXP's `CookieSchema`. Sent only when the extension's cookie policy
 * allows it (remote servers need a per-server grant).
 */
export const KaroxHostCookiesSchema = z.object({
  host: z
    .string()
    .min(1)
    .max(KaroxLimits.maxHostLength)
    .regex(COOKIE_HOST, 'host must be a hostname or IP literal'),
  cookies: z.array(CookieSchema).max(KaroxLimits.maxCookiesPerHost),
})

export const KaroxCookieJarSchema = z
  .array(KaroxHostCookiesSchema)
  .max(KaroxLimits.maxCookieHosts)

// ---------------------------------------------------------------------------
// karox/capabilities + karox/capabilitiesChanged
// ---------------------------------------------------------------------------

/** No params. `{}` or `null` are tolerated; unknown keys are ignored. */
export const KaroxCapabilitiesParamsSchema = z.object({}).nullish()

export const KaroxRuntimeSchema = z.enum(['electron', 'server'])

/**
 * `active`: the desktop app watches the system clipboard itself; `off`: it
 * could but the user disabled it; `unavailable`: this backend cannot watch a
 * clipboard (server/web edition).
 */
export const KaroxClipboardMonitorSchema = z.enum([
  'active',
  'off',
  'unavailable',
])

export const KaroxCapabilitiesSchema = z.object({
  /** {@link KXP_VERSION} of the server; clients accept any integer ≥ 1. */
  kxp: z.number().int().min(1),
  product: z.literal(KAROX_PRODUCT),
  appVersion: z.string().min(1).max(128),
  runtime: KaroxRuntimeSchema,
  features: z.object({
    /** `karox/links/offer` is registered on this server. */
    linkOffer: z.boolean(),
    /** `karox/links/add` is registered on this server. */
    linksAdd: z.boolean(),
  }),
  clipboardMonitor: KaroxClipboardMonitorSchema,
  /** Mirrors `app.clipboardFileTypes`. */
  captureFileTypes: z
    .array(z.string().regex(CAPTURE_FILE_TYPE))
    .max(KaroxLimits.maxCaptureFileTypes),
  limits: z.object({
    maxOfferItems: z.number().int().positive(),
    maxAddItems: z.number().int().positive(),
  }),
})

/** `karox/capabilitiesChanged` carries the full, current capabilities. */
export const KaroxCapabilitiesChangedParamsSchema = KaroxCapabilitiesSchema

// ---------------------------------------------------------------------------
// karox/links/offer + karox/links/settled
// ---------------------------------------------------------------------------

export const KaroxOfferOriginSchema = z.enum([
  'selection',
  'page',
  'clipboard',
  'quick-add',
])

export const KaroxLinkKindSchema = z.enum(['link', 'image', 'media', 'text'])

export const KaroxOfferItemSchema = z.object({
  url: KaroxLinkUrlSchema,
  text: LinkTextSchema.optional(),
  kind: KaroxLinkKindSchema,
  /** The link is an image rendered on the page (not merely linked). */
  onPageImage: z.boolean().optional(),
  /** The page asked for no `Referer` (`rel=noreferrer` / referrer policy). */
  noReferrer: z.boolean().optional(),
})

export const KaroxLinksOfferParamsSchema = z.object({
  offerId: KaroxRequestIdSchema,
  origin: KaroxOfferOriginSchema,
  page: z
    .object({
      url: KaroxRefererUrlSchema,
      title: LinkTextSchema.optional(),
    })
    .optional(),
  userAgent: UserAgentSchema.optional(),
  items: z.array(KaroxOfferItemSchema).min(1).max(KaroxLimits.maxOfferItems),
  cookies: KaroxCookieJarSchema.optional(),
})

/**
 * Returned immediately, before the user decides. `presented` says where the
 * picker appeared: a desktop window, a connected web UI dialog, or nowhere
 * yet (`no-client`: the server has no web UI connected; the extension should
 * offer to open it).
 */
export const KaroxLinksOfferResultSchema = z.object({
  batchId: z.uuid(),
  presented: z.enum(['window', 'web-dialog', 'no-client']),
})

/** Best-effort: the extension's service worker may be asleep. */
export const KaroxLinksSettledParamsSchema = z.object({
  offerId: KaroxRequestIdSchema,
  batchId: z.uuid(),
  outcome: z.enum(['added', 'cancelled', 'expired']),
  created: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
})

// ---------------------------------------------------------------------------
// karox/links/add
// ---------------------------------------------------------------------------

export const KaroxAddItemSchema = z.object({
  url: KaroxLinkUrlSchema,
  text: LinkTextSchema.optional(),
  referer: KaroxRefererUrlSchema.optional(),
})

export const KaroxLinksAddParamsSchema = z.object({
  addId: KaroxRequestIdSchema,
  items: z.array(KaroxAddItemSchema).min(1).max(KaroxLimits.maxAddItems),
  cookies: KaroxCookieJarSchema.optional(),
  userAgent: UserAgentSchema.optional(),
  /** `start` downloads now; `later` only adds to the queue. */
  action: z.enum(['start', 'later']),
  /** Target queue; omitted → the last-used queue. */
  queueId: z.string().min(1).max(KaroxLimits.maxQueueIdLength).optional(),
})

export const KaroxLinksAddResultSchema = z.object({
  /** Public task ids of the tasks created, in item order. */
  created: z.array(z.string().min(1)).max(KaroxLimits.maxAddItems),
  failed: z.number().int().nonnegative(),
})

// ---------------------------------------------------------------------------
// Types. `*Params` / `*Result` are the parsed (output) shapes handlers see;
// `*Input` are what a client may send before schema defaults apply.
// ---------------------------------------------------------------------------

export type KaroxCapabilities = z.output<typeof KaroxCapabilitiesSchema>
export type KaroxClipboardMonitor = z.output<typeof KaroxClipboardMonitorSchema>
export type KaroxHostCookies = z.output<typeof KaroxHostCookiesSchema>
export type KaroxOfferItem = z.output<typeof KaroxOfferItemSchema>
export type KaroxLinksOfferParams = z.output<typeof KaroxLinksOfferParamsSchema>
export type KaroxLinksOfferParamsInput = z.input<
  typeof KaroxLinksOfferParamsSchema
>
export type KaroxLinksOfferResult = z.output<typeof KaroxLinksOfferResultSchema>
export type KaroxLinksSettledParams = z.output<
  typeof KaroxLinksSettledParamsSchema
>
export type KaroxAddItem = z.output<typeof KaroxAddItemSchema>
export type KaroxLinksAddParams = z.output<typeof KaroxLinksAddParamsSchema>
export type KaroxLinksAddParamsInput = z.input<typeof KaroxLinksAddParamsSchema>
export type KaroxLinksAddResult = z.output<typeof KaroxLinksAddResultSchema>
