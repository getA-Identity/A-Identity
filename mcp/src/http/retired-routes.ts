/**
 * API paths this server no longer offers.
 *
 * Each one answers 410 Gone, for any method, so a caller that still asks learns that the path
 * is gone for good, which a 404 would leave open.
 */
import { sendJson, type RouteCtx } from './shared.js'

export const RETIRED_API_PATHS: readonly string[] = [
  '/api/near/check',
  '/api/near/x402/check',
  '/api/arc/session-key-demo',
  '/api/stellar/soroswap/quote',
]

export function handleRetiredRoutes({ res, url }: RouteCtx): boolean {
  if (!RETIRED_API_PATHS.includes(url.pathname)) return false
  sendJson(res, 410, { error: 'gone', message: 'This endpoint is no longer offered.' })
  return true
}
