/**
 * Which facilitator a seller talks to.
 *
 * OpenZeppelin Channels and any custom URL go through the stock HTTPFacilitatorClient of
 * @x402/core untouched. The A-Identity facilitator gets a small adapter, because its
 * endpoint predates the x402 v2 wire shape: the adapter sends both shapes in one body and
 * reads its answers back into the stock types. Nothing here decides whether a payment is
 * good; that stays with the facilitator and with the guard in paywall.ts.
 */
import { HTTPFacilitatorClient, type FacilitatorClient } from '@x402/core/server'
import type { PaymentPayload, PaymentRequirements, SettleResponse, SupportedResponse, VerifyResponse } from '@x402/core/types'

import {
  A_IDENTITY_BASE_URL,
  A_IDENTITY_FACILITATOR_PATH,
  OPENZEPPELIN_CHANNELS_URL,
  isFacilitatorClient,
  type ResolvedConfig,
} from './config.js'
import { KIT_ID } from './version.js'

/** A facilitator answer that is not a plain yes or no, carried with its HTTP status. */
export class FacilitatorHttpError extends Error {
  readonly statusCode: number
  readonly transaction?: string
  /** True when the payment was broadcast and its outcome is not known yet. */
  readonly ambiguous: boolean
  constructor(statusCode: number, message: string, options: { transaction?: string; ambiguous?: boolean } = {}) {
    super(message)
    this.name = 'FacilitatorHttpError'
    this.statusCode = statusCode
    this.ambiguous = options.ambiguous === true
    if (options.transaction) this.transaction = options.transaction
  }
}

function bearer(apiKey: string | undefined) {
  if (!apiKey) return undefined
  const headers = { Authorization: `Bearer ${apiKey}` }
  return async () => ({ verify: headers, settle: headers, supported: headers })
}

function text(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

/**
 * The A-Identity facilitator, spoken to in both wire shapes at once.
 *
 * It reads `paymentPayload.transaction` and `paymentRequirements.maxAmountRequired`; the
 * stock packages send `paymentPayload.payload.transaction` and `paymentRequirements.amount`.
 * The body below carries both, so it keeps working when the endpoint learns the newer shape.
 *
 * Every call names this package and its version in the x-a-identity-kit header. The
 * facilitator keeps it as a label on the settlement record, so the public receipt can say
 * which released kit a payment went through. It is self-reported and decides nothing.
 */
export class AIdentityFacilitatorClient implements FacilitatorClient {
  readonly url: string
  private readonly timeoutMs: number
  private readonly doFetch: typeof fetch

  constructor(options: { baseUrl?: string; timeoutMs?: number; fetch?: typeof fetch } = {}) {
    this.url = `${(options.baseUrl ?? A_IDENTITY_BASE_URL).replace(/\/+$/, '')}${A_IDENTITY_FACILITATOR_PATH}`
    this.timeoutMs = options.timeoutMs ?? 30_000
    this.doFetch = options.fetch ?? fetch
  }

  private body(paymentPayload: PaymentPayload, requirements: PaymentRequirements): string {
    const inner = (paymentPayload.payload ?? {}) as Record<string, unknown>
    return JSON.stringify({
      x402Version: paymentPayload.x402Version,
      paymentPayload: {
        ...paymentPayload,
        network: requirements.network,
        ...(typeof inner.transaction === 'string' ? { transaction: inner.transaction } : {}),
      },
      paymentRequirements: {
        ...requirements,
        maxAmountRequired: requirements.amount,
        resource: paymentPayload.resource?.url ?? '',
      },
    })
  }

  private async post(path: string, body: string): Promise<{ status: number; data: Record<string, unknown> }> {
    const res = await this.doFetch(`${this.url}/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'x-a-identity-kit': KIT_ID },
      body,
      signal: AbortSignal.timeout(this.timeoutMs),
    })
    let data: unknown = null
    try {
      data = await res.json()
    } catch {
      data = null
    }
    if (typeof data !== 'object' || data === null) {
      // No readable answer. On settle that is an unknown outcome, never a refusal.
      throw new FacilitatorHttpError(res.status, `the A-Identity facilitator answered HTTP ${res.status} without a JSON body`, { ambiguous: path === 'settle' && res.status >= 500 })
    }
    return { status: res.status, data: data as Record<string, unknown> }
  }

  async verify(paymentPayload: PaymentPayload, requirements: PaymentRequirements): Promise<VerifyResponse> {
    const { status, data } = await this.post('verify', this.body(paymentPayload, requirements))
    if (status !== 200 && status !== 400) {
      throw new FacilitatorHttpError(status, `the A-Identity facilitator refused verify with HTTP ${status}: ${text(data.invalidReason) || text(data.error)}`)
    }
    if (data.isValid === true) return { isValid: true, ...(text(data.payer) ? { payer: text(data.payer) } : {}) }
    return {
      isValid: false,
      invalidReason: text(data.code) || 'invalid_payment',
      invalidMessage: text(data.invalidReason) || 'the facilitator did not accept this payment',
    }
  }

  async settle(paymentPayload: PaymentPayload, requirements: PaymentRequirements): Promise<SettleResponse> {
    const { status, data } = await this.post('settle', this.body(paymentPayload, requirements))
    const transaction = text(data.transaction)
    if (status === 200 && data.success === true && transaction) {
      return { success: true, transaction, network: requirements.network, ...(text(data.payer) ? { payer: text(data.payer) } : {}) }
    }
    // A success without a transaction hash cannot be shown to anyone, and money may have
    // moved. It is an unknown outcome, so the buyer is never told to pay again.
    if (data.success === true) throw new FacilitatorHttpError(status, 'the facilitator reported success without a transaction hash', { ambiguous: true })
    const reason = text(data.errorReason) || text(data.error) || `HTTP ${status}`
    // 202 is this facilitator's word for "broadcast, and our own read could not confirm it".
    if (status === 202 || data.ambiguous === true) {
      throw new FacilitatorHttpError(status, `settlement is not confirmed yet: ${reason}`, { ambiguous: true, transaction })
    }
    // 403 (receiving account not allowlisted), 501 (not configured), 503 (fee budget): the
    // payment was not taken, and signing another one would not help.
    if (status === 401 || status === 403 || status === 501 || status === 503) {
      throw new FacilitatorHttpError(status, `A-Identity facilitator, ${text(data.code) || `HTTP ${status}`}: ${reason}`)
    }
    return {
      success: false,
      errorReason: text(data.code) || 'settlement_failed',
      errorMessage: reason,
      transaction,
      network: requirements.network,
    }
  }

  async getSupported(): Promise<SupportedResponse> {
    const res = await this.doFetch(`${this.url}/supported`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(this.timeoutMs) })
    if (!res.ok) throw new FacilitatorHttpError(res.status, `the A-Identity facilitator answered HTTP ${res.status} on /supported`)
    const data = (await res.json()) as { kinds?: unknown }
    const kinds = Array.isArray(data.kinds) ? (data.kinds as Record<string, unknown>[]) : []
    return {
      kinds: kinds
        .filter((k) => k.x402Version === 2 && typeof k.network === 'string' && k.network.startsWith('stellar:') && typeof k.scheme === 'string')
        .map((k) => {
          const extra = (typeof k.extra === 'object' && k.extra !== null ? k.extra : {}) as Record<string, unknown>
          return {
            x402Version: 2,
            scheme: k.scheme as string,
            network: k.network as `${string}:${string}`,
            // This facilitator assembles the transaction and pays the network fee itself.
            // The stock client refuses to sign unless the challenge says so, and the
            // endpoint does not publish the flag yet, so it is stated here when absent.
            extra: { ...extra, areFeesSponsored: typeof extra.areFeesSponsored === 'boolean' ? extra.areFeesSponsored : true },
          }
        }),
      extensions: [],
      signers: {},
    }
  }
}

/** The facilitator client for a validated configuration. No network call is made here. */
export function buildFacilitator(config: ResolvedConfig): FacilitatorClient {
  const f = config.facilitator
  if (isFacilitatorClient(f)) return f
  if (f === 'a-identity') return new AIdentityFacilitatorClient({ timeoutMs: config.settleTimeoutMs })
  const url = f === 'openzeppelin-channels' ? OPENZEPPELIN_CHANNELS_URL[config.network] : typeof f === 'string' ? f : f.url
  const apiKey = typeof f === 'object' && 'apiKey' in f && f.apiKey ? f.apiKey : config.facilitatorApiKey
  const createAuthHeaders = bearer(apiKey)
  return new HTTPFacilitatorClient({
    url: url.replace(/\/+$/, ''),
    timeoutMs: config.settleTimeoutMs,
    ...(createAuthHeaders ? { createAuthHeaders } : {}),
  })
}
