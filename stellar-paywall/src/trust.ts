/**
 * The optional trust hook: a verdict on the payer before the paid content is served.
 *
 * Off by default. Once a seller turns it on it is part of the gate: a hook that throws,
 * times out or answers something that is not a verdict refuses the request.
 */
import { A_IDENTITY_BASE_URL, type StellarNetwork } from './config.js'

export type Verdict = 'ALLOW' | 'WARN' | 'DENY'

export type TrustVerdict = {
  verdict: Verdict
  reasons?: string[]
  [extra: string]: unknown
}

export type TrustContext = {
  payer: string
  network: StellarNetwork
  payTo: string
  /** Token base units of the payment being verified. */
  amount: string
  asset: string
}

export type TrustHookConfig = {
  check: (context: TrustContext) => TrustVerdict | Promise<TrustVerdict>
  /** DENY (default) refuses only DENY. WARN refuses WARN as well. */
  blockOn?: 'DENY' | 'WARN'
  /** Bounded wait for the hook, in milliseconds. Default 5000. */
  timeoutMs?: number
}

export function isVerdict(v: unknown): v is TrustVerdict {
  if (typeof v !== 'object' || v === null) return false
  const verdict = (v as { verdict?: unknown }).verdict
  return verdict === 'ALLOW' || verdict === 'WARN' || verdict === 'DENY'
}

export type PayeeCheckOptions = {
  /** Base URL of the service answering GET /api/stellar/payee-check. */
  baseUrl?: string
  fetch?: typeof fetch
  timeoutMs?: number
}

/**
 * A ready-made hook that asks A-Identity's Stellar account check about the payer:
 * GET <baseUrl>/api/stellar/payee-check?account=<address>&network=<network>.
 *
 * Any answer that is not HTTP 200 with a verdict throws, and a thrown hook refuses.
 */
export function payeeCheckHook(options: PayeeCheckOptions = {}): TrustHookConfig['check'] {
  const baseUrl = (options.baseUrl ?? A_IDENTITY_BASE_URL).replace(/\/+$/, '')
  const doFetch = options.fetch ?? fetch
  const timeoutMs = options.timeoutMs ?? 4000
  return async ({ payer, network }) => {
    const url = `${baseUrl}/api/stellar/payee-check?account=${encodeURIComponent(payer)}&network=${encodeURIComponent(network)}`
    const res = await doFetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) throw new Error(`payee check answered HTTP ${res.status}`)
    const body: unknown = await res.json()
    if (!isVerdict(body)) throw new Error('payee check answered without a verdict')
    return body
  }
}
