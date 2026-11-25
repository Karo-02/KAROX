/**
 * Shared conformance vectors for the `karox/*` schemas. Both the app and the
 * extension run them, so the two sides agree byte-for-byte on what each
 * method accepts, including every boundary size. Exported from
 * `@karox/bridge-protocol/test-vectors`, never from the main entry, so no
 * production bundle carries them.
 */
import { KaroxLimits, KXP_VERSION } from './constants'

export interface KaroxVector {
  readonly name: string
  readonly value: unknown
}

export interface KaroxVectorSet {
  readonly valid: readonly KaroxVector[]
  readonly invalid: readonly KaroxVector[]
}

export type KaroxVectorSchemaName =
  | 'capabilitiesParams'
  | 'capabilities'
  | 'linksOfferParams'
  | 'linksOfferResult'
  | 'linksSettledParams'
  | 'linksAddParams'
  | 'linksAddResult'

const OFFER_ID = 'offer-0001'
const ADD_ID = 'add-00001'
const BATCH_ID = '6f1c1c52-8a7e-4d6b-9a55-4c2f0e3b7a11'
const HTTP_PREFIX = 'https://example.com/'

function urlOfBytes(bytes: number): string {
  return HTTP_PREFIX + 'a'.repeat(bytes - HTTP_PREFIX.length)
}

function repeat<T>(count: number, make: (index: number) => T): T[] {
  return Array.from({ length: count }, (_, index) => make(index))
}

const cookie = (index: number) => ({
  name: `c${index}`,
  value: 'v',
  domain: 'example.com',
})

const capabilities = {
  kxp: KXP_VERSION,
  product: 'karox',
  appVersion: '2.0.0-beta.46',
  runtime: 'electron',
  features: { linkOffer: true, linksAdd: false },
  clipboardMonitor: 'active',
  captureFileTypes: ['zip', 'mp4', '7z'],
  limits: {
    maxOfferItems: KaroxLimits.maxOfferItems,
    maxAddItems: KaroxLimits.maxAddItems,
  },
}

const offer = {
  offerId: OFFER_ID,
  origin: 'selection',
  items: [{ url: 'https://example.com/file.zip', kind: 'link' }],
}

const offerItems = (items: unknown[]) => ({ ...offer, items })
const offerItem = (item: Record<string, unknown>) =>
  offerItems([{ url: 'https://example.com/a.zip', kind: 'link', ...item }])

const add = {
  addId: ADD_ID,
  items: [{ url: 'https://example.com/file.zip' }],
  action: 'start',
}

const addItems = (items: unknown[]) => ({ ...add, items })

export const KaroxSchemaVectors: Readonly<
  Record<KaroxVectorSchemaName, KaroxVectorSet>
> = {
  capabilitiesParams: {
    valid: [
      { name: 'absent', value: undefined },
      { name: 'null', value: null },
      { name: 'empty object', value: {} },
      { name: 'unknown keys are ignored', value: { future: true } },
    ],
    invalid: [
      { name: 'string', value: 'x' },
      { name: 'number', value: 1 },
    ],
  },
  capabilities: {
    valid: [
      { name: 'electron, monitor active', value: capabilities },
      {
        name: 'server, monitor unavailable, no features',
        value: {
          ...capabilities,
          runtime: 'server',
          clipboardMonitor: 'unavailable',
          features: { linkOffer: false, linksAdd: false },
          captureFileTypes: [],
        },
      },
      {
        name: 'monitor off',
        value: { ...capabilities, clipboardMonitor: 'off' },
      },
      { name: 'newer kxp', value: { ...capabilities, kxp: 2 } },
      {
        name: 'additive unknown field',
        value: { ...capabilities, futureFlag: true },
      },
      {
        name: `${KaroxLimits.maxCaptureFileTypes} capture types`,
        value: {
          ...capabilities,
          captureFileTypes: repeat(
            KaroxLimits.maxCaptureFileTypes,
            (i) => `t${i}`
          ),
        },
      },
    ],
    invalid: [
      { name: 'kxp 0', value: { ...capabilities, kxp: 0 } },
      { name: 'fractional kxp', value: { ...capabilities, kxp: 1.5 } },
      { name: 'other product', value: { ...capabilities, product: 'motrix' } },
      { name: 'unknown runtime', value: { ...capabilities, runtime: 'web' } },
      {
        name: 'unknown monitor state',
        value: { ...capabilities, clipboardMonitor: 'on' },
      },
      {
        name: 'uppercase capture type',
        value: { ...capabilities, captureFileTypes: ['ZIP'] },
      },
      {
        name: `${KaroxLimits.maxCaptureFileTypes + 1} capture types`,
        value: {
          ...capabilities,
          captureFileTypes: repeat(
            KaroxLimits.maxCaptureFileTypes + 1,
            (i) => `t${i}`
          ),
        },
      },
      {
        name: 'missing features',
        value: { ...capabilities, features: undefined },
      },
      { name: 'empty appVersion', value: { ...capabilities, appVersion: '' } },
    ],
  },
  linksOfferParams: {
    valid: [
      { name: 'minimal', value: offer },
      {
        name: 'every optional field',
        value: {
          ...offer,
          origin: 'page',
          page: { url: 'https://example.com/list', title: 'Downloads' },
          userAgent: 'Mozilla/5.0',
          items: [
            {
              url: 'https://example.com/a.zip',
              text: 'A',
              kind: 'link',
              onPageImage: false,
              noReferrer: true,
            },
            {
              url: 'https://cdn.example.com/p.jpg',
              kind: 'image',
              onPageImage: true,
            },
            { url: 'ftp://ftp.example.com/b.iso', kind: 'media' },
            {
              url: 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567',
              kind: 'text',
            },
          ],
          cookies: [{ host: 'example.com', cookies: [cookie(0)] }],
        },
      },
      { name: 'origin clipboard', value: { ...offer, origin: 'clipboard' } },
      { name: 'origin quick-add', value: { ...offer, origin: 'quick-add' } },
      {
        name: `offerId of ${KaroxLimits.minIdLength} chars`,
        value: { ...offer, offerId: 'a'.repeat(KaroxLimits.minIdLength) },
      },
      {
        name: `offerId of ${KaroxLimits.maxIdLength} chars`,
        value: { ...offer, offerId: 'a'.repeat(KaroxLimits.maxIdLength) },
      },
      {
        name: `${KaroxLimits.maxOfferItems} items`,
        value: offerItems(
          repeat(KaroxLimits.maxOfferItems, (i) => ({
            url: `https://example.com/${i}.zip`,
            kind: 'link',
          }))
        ),
      },
      {
        name: `url of exactly ${KaroxLimits.maxUrlBytes} bytes`,
        value: offerItem({ url: urlOfBytes(KaroxLimits.maxUrlBytes) }),
      },
      {
        name: `text of ${KaroxLimits.maxTextLength} chars`,
        value: offerItem({ text: 'x'.repeat(KaroxLimits.maxTextLength) }),
      },
      {
        name: `${KaroxLimits.maxCookieHosts} cookie hosts`,
        value: {
          ...offer,
          cookies: repeat(KaroxLimits.maxCookieHosts, (i) => ({
            host: `h${i}.example.com`,
            cookies: [cookie(i)],
          })),
        },
      },
      {
        name: `${KaroxLimits.maxCookiesPerHost} cookies for one host`,
        value: {
          ...offer,
          cookies: [
            {
              host: 'example.com',
              cookies: repeat(KaroxLimits.maxCookiesPerHost, cookie),
            },
          ],
        },
      },
      {
        name: 'IPv6 literal host',
        value: offerItem({ url: 'http://[::1]:8080/f' }),
      },
    ],
    invalid: [
      { name: 'missing params', value: undefined },
      { name: 'positional params', value: [offer] },
      { name: 'no items', value: offerItems([]) },
      {
        name: `${KaroxLimits.maxOfferItems + 1} items`,
        value: offerItems(
          repeat(KaroxLimits.maxOfferItems + 1, (i) => ({
            url: `https://example.com/${i}.zip`,
            kind: 'link',
          }))
        ),
      },
      {
        name: `offerId of ${KaroxLimits.minIdLength - 1} chars`,
        value: { ...offer, offerId: 'a'.repeat(KaroxLimits.minIdLength - 1) },
      },
      {
        name: `offerId of ${KaroxLimits.maxIdLength + 1} chars`,
        value: { ...offer, offerId: 'a'.repeat(KaroxLimits.maxIdLength + 1) },
      },
      {
        name: 'offerId with a space',
        value: { ...offer, offerId: 'offer 0001' },
      },
      {
        name: 'offerId with Unicode',
        value: { ...offer, offerId: 'offer-é001' },
      },
      { name: 'unknown origin', value: { ...offer, origin: 'drag' } },
      { name: 'unknown kind', value: offerItem({ kind: 'video' }) },
      {
        name: `url of ${KaroxLimits.maxUrlBytes + 1} bytes`,
        value: offerItem({ url: urlOfBytes(KaroxLimits.maxUrlBytes + 1) }),
      },
      {
        name: `multi-byte url over ${KaroxLimits.maxUrlBytes} bytes`,
        value: offerItem({
          url: HTTP_PREFIX + 'é'.repeat((KaroxLimits.maxUrlBytes - 18) / 2),
        }),
      },
      {
        name: `text of ${KaroxLimits.maxTextLength + 1} chars`,
        value: offerItem({ text: 'x'.repeat(KaroxLimits.maxTextLength + 1) }),
      },
      {
        name: 'javascript: url',
        value: offerItem({ url: 'javascript:alert(1)' }),
      },
      { name: 'data: url', value: offerItem({ url: 'data:text/plain,hi' }) },
      { name: 'file: url', value: offerItem({ url: 'file:///etc/passwd' }) },
      {
        name: 'browser-internal url',
        value: offerItem({ url: 'chrome://settings' }),
      },
      { name: 'relative url', value: offerItem({ url: '/file.zip' }) },
      {
        name: 'url with a space',
        value: offerItem({ url: 'https://example.com/a b' }),
      },
      {
        name: 'url with a newline',
        value: offerItem({ url: 'https://example.com/a\nb' }),
      },
      {
        name: 'url with leading whitespace',
        value: offerItem({ url: ' https://example.com/a' }),
      },
      {
        name: 'magnet without exact topic',
        value: offerItem({ url: 'magnet:?dn=file' }),
      },
      {
        name: 'page url that is not http(s)',
        value: { ...offer, page: { url: 'ftp://example.com/', title: 't' } },
      },
      {
        name: `${KaroxLimits.maxCookieHosts + 1} cookie hosts`,
        value: {
          ...offer,
          cookies: repeat(KaroxLimits.maxCookieHosts + 1, (i) => ({
            host: `h${i}.example.com`,
            cookies: [cookie(i)],
          })),
        },
      },
      {
        name: `${KaroxLimits.maxCookiesPerHost + 1} cookies for one host`,
        value: {
          ...offer,
          cookies: [
            {
              host: 'example.com',
              cookies: repeat(KaroxLimits.maxCookiesPerHost + 1, cookie),
            },
          ],
        },
      },
      {
        name: 'cookie host with a path',
        value: {
          ...offer,
          cookies: [{ host: 'example.com/x', cookies: [cookie(0)] }],
        },
      },
      {
        name: 'malformed cookie',
        value: {
          ...offer,
          cookies: [{ host: 'example.com', cookies: [{ name: 'a' }] }],
        },
      },
      { name: 'empty userAgent', value: { ...offer, userAgent: '' } },
    ],
  },
  linksOfferResult: {
    valid: [
      { name: 'window', value: { batchId: BATCH_ID, presented: 'window' } },
      {
        name: 'web dialog',
        value: { batchId: BATCH_ID, presented: 'web-dialog' },
      },
      {
        name: 'no client',
        value: { batchId: BATCH_ID, presented: 'no-client' },
      },
    ],
    invalid: [
      {
        name: 'non-uuid batchId',
        value: { batchId: 'b1', presented: 'window' },
      },
      {
        name: 'unknown presentation',
        value: { batchId: BATCH_ID, presented: 'tray' },
      },
    ],
  },
  linksSettledParams: {
    valid: [
      {
        name: 'added',
        value: {
          offerId: OFFER_ID,
          batchId: BATCH_ID,
          outcome: 'added',
          created: 3,
          failed: 1,
        },
      },
      {
        name: 'cancelled',
        value: {
          offerId: OFFER_ID,
          batchId: BATCH_ID,
          outcome: 'cancelled',
          created: 0,
          failed: 0,
        },
      },
      {
        name: 'expired',
        value: {
          offerId: OFFER_ID,
          batchId: BATCH_ID,
          outcome: 'expired',
          created: 0,
          failed: 0,
        },
      },
    ],
    invalid: [
      {
        name: 'unknown outcome',
        value: {
          offerId: OFFER_ID,
          batchId: BATCH_ID,
          outcome: 'done',
          created: 0,
          failed: 0,
        },
      },
      {
        name: 'negative count',
        value: {
          offerId: OFFER_ID,
          batchId: BATCH_ID,
          outcome: 'added',
          created: -1,
          failed: 0,
        },
      },
      {
        name: 'missing offerId',
        value: { batchId: BATCH_ID, outcome: 'added', created: 1, failed: 0 },
      },
    ],
  },
  linksAddParams: {
    valid: [
      { name: 'minimal start', value: add },
      { name: 'later', value: { ...add, action: 'later' } },
      {
        name: 'every optional field',
        value: {
          ...add,
          items: [
            {
              url: 'https://example.com/a.zip',
              text: 'A',
              referer: 'https://example.com/list',
            },
          ],
          cookies: [{ host: 'example.com', cookies: [cookie(0)] }],
          userAgent: 'Mozilla/5.0',
          queueId: 'queue-main',
        },
      },
      {
        name: `${KaroxLimits.maxAddItems} items`,
        value: addItems(
          repeat(KaroxLimits.maxAddItems, (i) => ({
            url: `https://example.com/${i}.zip`,
          }))
        ),
      },
      {
        name: 'magnet item',
        value: addItems([
          {
            url: 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567',
          },
        ]),
      },
    ],
    invalid: [
      { name: 'missing params', value: undefined },
      { name: 'no items', value: addItems([]) },
      {
        name: `${KaroxLimits.maxAddItems + 1} items`,
        value: addItems(
          repeat(KaroxLimits.maxAddItems + 1, (i) => ({
            url: `https://example.com/${i}.zip`,
          }))
        ),
      },
      { name: 'unknown action', value: { ...add, action: 'pause' } },
      { name: 'missing action', value: { ...add, action: undefined } },
      { name: 'empty queueId', value: { ...add, queueId: '' } },
      {
        name: `addId of ${KaroxLimits.minIdLength - 1} chars`,
        value: { ...add, addId: 'a'.repeat(KaroxLimits.minIdLength - 1) },
      },
      {
        name: 'javascript: referer',
        value: addItems([
          { url: 'https://example.com/a.zip', referer: 'javascript:void(0)' },
        ]),
      },
      {
        name: `url of ${KaroxLimits.maxUrlBytes + 1} bytes`,
        value: addItems([{ url: urlOfBytes(KaroxLimits.maxUrlBytes + 1) }]),
      },
      {
        name: `${KaroxLimits.maxCookieHosts + 1} cookie hosts`,
        value: {
          ...add,
          cookies: repeat(KaroxLimits.maxCookieHosts + 1, (i) => ({
            host: `h${i}.example.com`,
            cookies: [],
          })),
        },
      },
    ],
  },
  linksAddResult: {
    valid: [
      { name: 'all created', value: { created: ['t1', 't2'], failed: 0 } },
      { name: 'none created', value: { created: [], failed: 2 } },
    ],
    invalid: [
      {
        name: `${KaroxLimits.maxAddItems + 1} created`,
        value: {
          created: repeat(KaroxLimits.maxAddItems + 1, (i) => `t${i}`),
          failed: 0,
        },
      },
      { name: 'negative failed', value: { created: [], failed: -1 } },
      { name: 'empty task id', value: { created: [''], failed: 0 } },
    ],
  },
}
