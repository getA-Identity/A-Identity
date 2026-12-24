/**
 * The receipt of one settled request.
 *
 * It names the kit and its version so a published receipt can be matched to a release, and
 * it carries the transaction hash with a stellar.expert link, because a receipt without a
 * hash is a claim.
 */
import type { StellarNetwork } from './config.js'
import type { TrustVerdict } from './trust.js'
import { KIT_NAME, KIT_VERSION } from './version.js'

export const RECEIPT_HEADER = 'X-Paywall-Receipt'
export const KIT_HEADER = 'X-Paywall-Kit'

export type PaywallReceipt = {
  kit: { name: string; version: string }
  network: StellarNetwork
  transaction: string
  explorerUrl: string
  payer: string | null
  payTo: string
  /** Token base units as the facilitator settled them (USDC on Stellar has 7 decimals). */
  amount: string
  asset: string
  priceUsd: string | null
  /** "METHOD /path" of the request that was paid for. */
  resource: string
  facilitator: string
  settledAt: string
  trust?: Pick<TrustVerdict, 'verdict' | 'reasons'>
}

export function explorerTxUrl(network: StellarNetwork, transaction: string): string {
  return `https://stellar.expert/explorer/${network === 'stellar:pubnet' ? 'public' : 'testnet'}/tx/${transaction}`
}

export function buildReceipt(input: Omit<PaywallReceipt, 'kit' | 'explorerUrl'>): PaywallReceipt {
  return {
    kit: { name: KIT_NAME, version: KIT_VERSION },
    ...input,
    explorerUrl: explorerTxUrl(input.network, input.transaction),
  }
}

/** Base64 of the JSON receipt, the same encoding x402 uses for PAYMENT-RESPONSE. */
export function encodeReceipt(receipt: PaywallReceipt): string {
  return Buffer.from(JSON.stringify(receipt), 'utf8').toString('base64')
}

export function decodeReceipt(header: string): PaywallReceipt {
  return JSON.parse(Buffer.from(header, 'base64').toString('utf8')) as PaywallReceipt
}
