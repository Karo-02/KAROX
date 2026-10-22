import { ErrorCodes, type MdxpError } from '@motrix/mdxp'

/**
 * Application error codes carried in `error.data.appCode`. The numeric
 * JSON-RPC code always comes from MDXP's `ErrorCodes`; KAROX never mints its
 * own numbers in the shared -32000..-32099 range.
 */
export const KaroxErrorAppCodes = Object.freeze({
  /**
   * `karox/links/offer` (and `karox/links/add`) refused because the app is
   * saturated: too many pending batches, or this session exceeded its rate.
   * The handler decides; the wire code is MDXP `RateLimited` (-32004) and the
   * request may be retried later with the SAME id.
   */
  Busy: 'karox.busy',
} as const)

/** Numeric JSON-RPC code of a {@link KaroxErrorAppCodes.Busy} refusal. */
export const KAROX_BUSY_ERROR_CODE = ErrorCodes.RateLimited

export function makeKaroxBusyError(
  message = 'busy',
  retryAfterSec?: number
): MdxpError {
  return {
    code: KAROX_BUSY_ERROR_CODE,
    message,
    data: {
      appCode: KaroxErrorAppCodes.Busy,
      retryable: true,
      ...(retryAfterSec === undefined ? {} : { retryAfterSec }),
    },
  }
}

/** True for a wire error (or thrown value) that is a KAROX `busy` refusal. */
export function isKaroxBusyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const { code, data } = error as { code?: unknown; data?: unknown }
  return (
    code === KAROX_BUSY_ERROR_CODE &&
    typeof data === 'object' &&
    data !== null &&
    (data as { appCode?: unknown }).appCode === KaroxErrorAppCodes.Busy
  )
}
