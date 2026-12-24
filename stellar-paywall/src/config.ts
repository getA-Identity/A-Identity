/**
 * Configuration, validated once and never trusted half-way.
 *
 * Every problem is collected rather than thrown one at a time, because a seller fixing a
 * deployment wants the whole list. An invalid configuration never becomes a working
 * paywall: `stellarPaywall` turns it into a middleware that refuses.
 */
import { StrKey } from '@stellar/stellar-sdk'
import type { FacilitatorClient } from '@x402/core/server'

import type { PaywallReceipt } from './receipt.js'
import type { TrustHookConfig } from './trust.js'

export type StellarNetwork = 'stellar:pubnet' | 'stellar:testnet'
export const NETWORKS: readonly StellarNetwork[] = ['stellar:pubnet', 'stellar:testnet']

/** OpenZeppelin Channels, the public x402 facilitator for Stellar. Needs an API key. */
export const OPENZEPPELIN_CHANNELS_URL: Record<StellarNetwork, string> = {
  'stellar:pubnet': 'https://channels.openzeppelin.com/x402',
  'stellar:testnet': 'https://channels.openzeppelin.com/x402/testnet',
}
/** Where a seller generates that key. Shown in errors, never called by the kit. */
export const OPENZEPPELIN_CHANNELS_KEY_PAGE: Record<StellarNetwork, string> = {
  'stellar:pubnet': 'https://channels.openzeppelin.com/gen',
  'stellar:testnet': 'https://channels.openzeppelin.com/testnet/gen',
}
/** The A-Identity facilitator. Its settle endpoint is allowlisted by receiving account. */
export const A_IDENTITY_BASE_URL = 'https://a-identity-backend.onrender.com'
export const A_IDENTITY_FACILITATOR_PATH = '/api/x402/stellar/facilitator'

export type PaidRoute = {
  /** Price in US dollars, settled in USDC. A decimal string such as "0.01" is safest. */
  priceUsd: string | number
  description?: string
  mimeType?: string
}

export type FacilitatorChoice =
  | 'openzeppelin-channels'
  | 'a-identity'
  | string
  | { url: string; apiKey?: string }
  | FacilitatorClient

export type SettlementState = 'confirmed' | 'failed' | 'pending'

export type StellarPaywallConfig = {
  /** stellar:pubnet (mainnet, real USDC) or stellar:testnet. */
  network: StellarNetwork
  /** The Stellar account (G...) that receives the USDC. A public address, never a key. */
  payTo: string
  /** "METHOD /path" to price. A route that is not listed here is not protected. */
  routes: Record<string, PaidRoute>
  /** Who verifies and broadcasts: a named facilitator, a URL, or a client object. */
  facilitator: FacilitatorChoice
  /** API key for the facilitator. Required for openzeppelin-channels. */
  facilitatorApiKey?: string
  /** Bounded wait for one settlement, in milliseconds. Default 30000. */
  settleTimeoutMs?: number
  /** What Retry-After says on a retryable refusal, in seconds. Default 5. */
  retryAfterSeconds?: number
  /** How long an unconfirmed settlement stays retryable, in milliseconds. Default 180000. */
  pendingTtlMs?: number
  /** Soroban RPC used to read an unconfirmed settlement. Testnet has a default. */
  rpcUrl?: string
  /** Replace the RPC read of an unconfirmed settlement. */
  confirmSettlement?: (transaction: string, network: StellarNetwork) => Promise<SettlementState>
  /** Optional verdict on the payer before serving. Once set, its errors refuse. */
  trust?: TrustHookConfig
  /** Called once per settled request, before the response is released. */
  onReceipt?: (receipt: PaywallReceipt) => void | Promise<void>
  /** Where the kit reports problems. Default console.error. */
  logger?: (message: string) => void
}

export type ResolvedRoute = { key: string; method: string; path: string; priceUsd: string; description?: string; mimeType?: string }

export type ResolvedConfig = {
  network: StellarNetwork
  payTo: string
  routes: ResolvedRoute[]
  facilitator: FacilitatorChoice
  facilitatorLabel: string
  facilitatorApiKey?: string
  settleTimeoutMs: number
  retryAfterSeconds: number
  pendingTtlMs: number
  rpcUrl?: string
  confirmSettlement?: StellarPaywallConfig['confirmSettlement']
  trust?: TrustHookConfig
  onReceipt?: StellarPaywallConfig['onReceipt']
  logger: (message: string) => void
}

export type ConfigResult =
  | { ok: true; config: ResolvedConfig }
  | { ok: false; problems: string[]; routeKeys: string[] | null; logger: (message: string) => void }

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']
const ROUTE_KEY = new RegExp(`^(${METHODS.join('|')}) (/\\S*)$`)
/** USDC on Stellar has 7 decimals, so a price finer than that cannot be charged. */
const PRICE = /^\d{1,7}(\.\d{1,7})?$/

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

/**
 * A facilitator URL as it is checked and shown. The label goes on every receipt and so to
 * every buyer: it carries no query string and no fragment, and a URL with a user name or
 * password is refused, because fetch rejects it with an error that repeats the whole URL.
 */
function facilitatorUrl(v: string, problems: string[]): string {
  const u = new URL(v)
  if (u.username || u.password) problems.push('facilitator URL must not carry a user name or password: pass the key as facilitatorApiKey (or { url, apiKey }) instead')
  return `${u.origin}${u.pathname}`
}

export function isFacilitatorClient(v: unknown): v is FacilitatorClient {
  return (
    isRecord(v) &&
    typeof v.verify === 'function' &&
    typeof v.settle === 'function' &&
    typeof v.getSupported === 'function'
  )
}

/** A price as a plain decimal string, or null when it cannot be charged. */
export function normalizePrice(v: unknown): string | null {
  // A number is formatted without exponent notation, so 1e-7 reads as 0.0000001.
  const s = typeof v === 'number' && Number.isFinite(v) ? v.toFixed(7).replace(/\.?0+$/, '') : typeof v === 'string' ? v.trim().replace(/^\$/, '') : ''
  if (!PRICE.test(s)) return null
  return Number(s) > 0 ? s : null
}

function positiveInt(name: string, v: unknown, fallback: number, max: number, problems: string[]): number {
  if (v === undefined) return fallback
  if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0 || v > max) {
    problems.push(`${name} must be a whole number between 1 and ${max}`)
    return fallback
  }
  return v
}

export function validateConfig(input: unknown): ConfigResult {
  const problems: string[] = []
  const c: Record<string, unknown> = isRecord(input) ? input : {}
  if (!isRecord(input)) problems.push('config is missing: pass { network, payTo, routes, facilitator }')
  const logger = typeof c.logger === 'function' ? (c.logger as (m: string) => void) : (m: string) => console.error(m)

  const network = c.network
  if (network !== 'stellar:pubnet' && network !== 'stellar:testnet') {
    problems.push(`network must be one of ${NETWORKS.join(', ')}`)
  }

  const payTo = typeof c.payTo === 'string' ? c.payTo.trim() : ''
  if (!payTo) {
    problems.push('payTo is missing: set the Stellar account (G...) that receives the USDC')
  } else if (payTo.startsWith('S')) {
    // Said separately because it is the one mistake that leaks something.
    problems.push('payTo looks like a secret key (S...). The paywall needs the public account (G...) only; remove the secret from this configuration')
  } else if (!StrKey.isValidEd25519PublicKey(payTo)) {
    problems.push('payTo is not a valid Stellar account id (G... with a correct checksum)')
  }

  let routeKeys: string[] | null = null
  const routes: ResolvedRoute[] = []
  if (!isRecord(c.routes) || Object.keys(c.routes).length === 0) {
    problems.push('routes is missing or empty: list at least one "METHOD /path" with a priceUsd')
  } else {
    routeKeys = []
    for (const [key, raw] of Object.entries(c.routes)) {
      const m = ROUTE_KEY.exec(key)
      if (!m) {
        problems.push(`route "${key}" must be written as "METHOD /path", for example "GET /weather"`)
        routeKeys = null
        break
      }
      routeKeys.push(key)
      const priceUsd = normalizePrice(isRecord(raw) ? raw.priceUsd : undefined)
      if (!priceUsd) {
        problems.push(`route "${key}" needs priceUsd: a positive amount in US dollars with at most 7 decimals, for example "0.01"`)
        continue
      }
      const r = raw as Record<string, unknown>
      routes.push({
        key,
        method: m[1] as string,
        path: m[2] as string,
        priceUsd,
        ...(typeof r.description === 'string' ? { description: r.description } : {}),
        ...(typeof r.mimeType === 'string' ? { mimeType: r.mimeType } : {}),
      })
    }
  }

  const apiKey = typeof c.facilitatorApiKey === 'string' && c.facilitatorApiKey.trim() ? c.facilitatorApiKey.trim() : undefined
  const f = c.facilitator
  let facilitatorLabel = ''
  if (f === 'openzeppelin-channels') {
    facilitatorLabel = 'openzeppelin-channels'
    if (!apiKey) {
      const page = network === 'stellar:pubnet' || network === 'stellar:testnet' ? ` (generate one at ${OPENZEPPELIN_CHANNELS_KEY_PAGE[network]})` : ''
      problems.push(`facilitatorApiKey is missing: OpenZeppelin Channels refuses requests without a key${page}`)
    }
  } else if (f === 'a-identity') {
    facilitatorLabel = 'a-identity'
  } else if (typeof f === 'string' && isHttpUrl(f)) {
    facilitatorLabel = facilitatorUrl(f, problems)
  } else if (isRecord(f) && typeof f.url === 'string' && isHttpUrl(f.url)) {
    facilitatorLabel = facilitatorUrl(f.url, problems)
  } else if (isFacilitatorClient(f)) {
    facilitatorLabel = 'custom client'
  } else {
    problems.push('facilitator must be "openzeppelin-channels", "a-identity", an http(s) URL, { url, apiKey }, or a facilitator client object')
  }

  const settleTimeoutMs = positiveInt('settleTimeoutMs', c.settleTimeoutMs, 30_000, 120_000, problems)
  const retryAfterSeconds = positiveInt('retryAfterSeconds', c.retryAfterSeconds, 5, 3600, problems)
  const pendingTtlMs = positiveInt('pendingTtlMs', c.pendingTtlMs, 180_000, 86_400_000, problems)

  if (c.rpcUrl !== undefined && !(typeof c.rpcUrl === 'string' && isHttpUrl(c.rpcUrl))) problems.push('rpcUrl must be an http(s) URL')
  if (c.confirmSettlement !== undefined && typeof c.confirmSettlement !== 'function') problems.push('confirmSettlement must be a function')
  if (c.onReceipt !== undefined && typeof c.onReceipt !== 'function') problems.push('onReceipt must be a function')
  if (c.trust !== undefined) {
    // A trust hook the seller asked for and we cannot run is a refusal, never a skip.
    if (!isRecord(c.trust) || typeof c.trust.check !== 'function') problems.push('trust must be { check: function, blockOn?: "DENY" | "WARN", timeoutMs?: number }')
    else if (c.trust.blockOn !== undefined && c.trust.blockOn !== 'DENY' && c.trust.blockOn !== 'WARN') problems.push('trust.blockOn must be "DENY" or "WARN"')
  }

  if (problems.length > 0) return { ok: false, problems, routeKeys, logger }
  return {
    ok: true,
    config: {
      network: network as StellarNetwork,
      payTo,
      routes,
      facilitator: f as FacilitatorChoice,
      facilitatorLabel,
      ...(apiKey ? { facilitatorApiKey: apiKey } : {}),
      settleTimeoutMs,
      retryAfterSeconds,
      pendingTtlMs,
      ...(typeof c.rpcUrl === 'string' ? { rpcUrl: c.rpcUrl } : {}),
      ...(c.confirmSettlement ? { confirmSettlement: c.confirmSettlement as StellarPaywallConfig['confirmSettlement'] } : {}),
      ...(c.trust ? { trust: c.trust as TrustHookConfig } : {}),
      ...(c.onReceipt ? { onReceipt: c.onReceipt as StellarPaywallConfig['onReceipt'] } : {}),
      logger,
    },
  }
}
