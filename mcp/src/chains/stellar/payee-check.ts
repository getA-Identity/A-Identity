/**
 * The basic Stellar payee check: who is this account, before an agent pays it USDC.
 *
 * Read-only. Every fact comes from a live Horizon or Soroban RPC read of the network the
 * caller named, plus one bounded GET of the payee's own stellar.toml when the account names a
 * home_domain. Nothing is signed, nothing is stored, and no key is involved.
 *
 * The verdict vocabulary is the one the rest of the product speaks: ALLOW, WARN, DENY. The
 * rules are ONE table (PAYEE_RULES below), evaluated in order and repeated in every answer,
 * so a reader can check the verdict against the facts without reading this file. Two
 * properties are held by tests rather than by intent:
 *
 *   1. ALLOW is positive, never a default. It is its own rule with its own conditions, and an
 *      answer in which no rule fired is WARN. A payee with no on-chain identity (no listing in
 *      its home domain's stellar.toml and no inbound payment history) is WARN at best.
 *   2. A failed read is never ALLOW. If Horizon, RPC or a toml fetch that was owed did not
 *      answer, the verdict is WARN (or DENY when a completed read already proves a payment
 *      would fail) and `reads` says which read failed.
 *
 * What this check is not: it is not KYC, not a sanctions screen and not a reputation score.
 * Inbound history can be manufactured by the payee from a second account, and a stellar.toml
 * proves control of a domain, not good faith. The answer says so in `caveats`.
 *
 * The home_domain is text the payee wrote on the ledger, so it is untrusted input to a server
 * side fetch. It is screened here as a hostname (tomlUrlFor), and the fetch itself goes
 * through ../../evm-pay-check/safe-get.ts: https on port 443 only, no IP literals, no
 * credentials, no redirects followed, every resolved address checked inside the connection's
 * own DNS lookup, 8 seconds, 64 KiB.
 */
import { Address, xdr } from '@stellar/stellar-sdk'

import { safeHttpsGet } from '../../evm-pay-check/safe-get.js'
import { addressUrl } from '../explorer.js'
import type { ChainDescriptor } from '../types.js'
import { stellarRpcUrls } from './client.js'
import { isAccountId, isContractId } from './strkey.js'

export type PayeeVerdict = 'ALLOW' | 'WARN' | 'DENY'

/** The thresholds the rules use, published in every answer. */
export const PAYEE_THRESHOLDS = {
  /** An account younger than this is WARN: a fresh account has no track record to read. */
  minAccountAgeDays: 30,
  /** Inbound payments (from someone else) that count as a history. */
  minInboundPayments: 1,
  /** Horizon page size and page cap for the payment scan, oldest first. */
  paymentPageLimit: 200,
  paymentMaxPages: 2,
  /** The longest account parameter that is looked at; a StrKey is 56 characters. */
  maxAccountChars: 120,
} as const

// ── the network seams ────────────────────────────────────────────────────────────────

/** JSON over HTTP, for Horizon and Soroban RPC. Tests pass a fake. */
export type PayeeHttpFetch = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<{ status: number; json(): Promise<unknown> }>

/** The screened GET for stellar.toml. Tests pass a fake, or the real one with a fake resolver. */
export type TomlGet = (url: string) => Promise<{ status: number; body: string } | { refused: string }>

export type PayeeCheckDeps = {
  fetch?: PayeeHttpFetch
  tomlGet?: TomlGet
  env?: NodeJS.ProcessEnv
  now?: () => Date
  timeoutMs?: number
}

function defaultFetch(timeoutMs: number): PayeeHttpFetch {
  return async (url, init) => {
    const res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) })
    return { status: res.status, json: () => res.json() as Promise<unknown> }
  }
}

const defaultTomlGet: TomlGet = (url) => safeHttpsGet(url, 'text/plain, application/toml;q=0.9, */*;q=0.1')

// ── facts ────────────────────────────────────────────────────────────────────────────

export type ReadStatus = { status: 'ok' | 'failed' | 'skipped'; host: string | null; detail: string | null }

export type TomlStatus = 'listed' | 'not_listed' | 'not_found' | 'refused' | 'unreadable' | 'skipped'

export type PayeeFacts = {
  kind: 'account' | 'contract' | 'invalid'
  /** The address as checked. For an invalid input, what was sent, cut to 64 characters. */
  account: string
  exists: boolean | null
  createdAt: string | null
  ageDays: number | null
  /** Where the age comes from. Only `create_account` is exact; the other two are lower bounds. */
  ageBasis: 'create_account' | 'earliest_retained_operation' | 'sequence_ledger' | null
  ageIsLowerBound: boolean
  fundedBy: string | null
  usdc: {
    issuer: string | null
    contract: string | null
    trustline: boolean | null
    authorized: boolean | null
    balance: string | null
  }
  homeDomain: string | null
  toml: { url: string | null; status: TomlStatus; listsAccount: boolean | null; detail: string | null }
  payments: {
    received: number
    usdcReceived: number
    distinctSenders: number
    firstReceivedAt: string | null
    lastReceivedAt: string | null
    operationsScanned: number
    /** True when the page cap was reached, so the counts are "at least". */
    capped: boolean
  } | null
  contract: {
    isCircleUsdc: boolean
    exists: boolean | null
    executable: 'stellar_asset' | 'wasm' | null
    wasmHash: string | null
    liveUntilLedger: number | null
  } | null
  thresholds: typeof PAYEE_THRESHOLDS
}

export type PayeeReads = { horizon: ReadStatus; rpc: ReadStatus; toml: ReadStatus }

// ── the rule table ───────────────────────────────────────────────────────────────────

type RuleInput = { facts: PayeeFacts; reads: PayeeReads }

export type PayeeRule = {
  id: string
  verdict: PayeeVerdict
  /** The condition in plain words, as published. */
  when: string
  test: (x: RuleInput) => boolean
  reason: (x: RuleInput) => string
}

const hasHistory = (f: PayeeFacts): boolean => (f.payments?.received ?? 0) >= PAYEE_THRESHOLDS.minInboundPayments
const tomlMatches = (f: PayeeFacts): boolean => f.toml.status === 'listed'
const isLiveAccount = (f: PayeeFacts): boolean => f.kind === 'account' && f.exists === true
const trustlineOk = (f: PayeeFacts): boolean => f.usdc.trustline === true && f.usdc.authorized === true
const oldEnough = (f: PayeeFacts): boolean => f.ageDays !== null && f.ageDays >= PAYEE_THRESHOLDS.minAccountAgeDays
const anyReadFailed = (r: PayeeReads): boolean => r.horizon.status === 'failed' || r.rpc.status === 'failed' || r.toml.status === 'failed'

function missingIdentity(f: PayeeFacts): string {
  const parts: string[] = []
  if (!f.homeDomain) parts.push('it names no home_domain')
  else if (f.toml.status === 'not_listed') parts.push(`the stellar.toml at ${f.homeDomain} does not list it`)
  else if (f.toml.status === 'not_found') parts.push(`${f.homeDomain} serves no stellar.toml`)
  else if (f.toml.status === 'refused') parts.push(`its home_domain was not read (${f.toml.detail ?? 'refused'})`)
  else if (f.toml.status === 'unreadable') parts.push(`the stellar.toml at ${f.homeDomain} could not be read`)
  parts.push(
    !f.payments
      ? 'its payment history was not read'
      : f.payments.capped
        ? `nobody else paid it in the first ${f.payments.operationsScanned} payment operations read (the scan stops there)`
        : 'nobody else has paid it in the history Horizon keeps',
  )
  return parts.join(', and ')
}

/**
 * The whole decision, in order. DENY rules first, then WARN, then the one ALLOW rule.
 * The verdict is the strongest rule that fired: any DENY is DENY, else any WARN is WARN, else
 * ALLOW only if the ALLOW rule itself fired. Nothing fired is WARN (see decide()).
 */
export const PAYEE_RULES: readonly PayeeRule[] = [
  {
    id: 'malformed_address',
    verdict: 'DENY',
    when: 'The address is not a valid Stellar account (G...) or contract (C...) StrKey: wrong length, alphabet, type or checksum.',
    test: ({ facts }) => facts.kind === 'invalid',
    reason: () =>
      'This is not a valid Stellar address. A payee is a 56-character G... account or C... contract with a correct checksum; a muxed M... address is not accepted here, pass the G... account behind it.',
  },
  {
    id: 'account_not_found',
    verdict: 'DENY',
    when: 'Horizon answers that the account does not exist on this network.',
    test: ({ facts }) => facts.kind === 'account' && facts.exists === false,
    reason: () => 'This account does not exist on this network, so a USDC payment to it would fail.',
  },
  {
    id: 'payee_is_usdc_issuer',
    verdict: 'DENY',
    when: "The account is Circle's USDC issuer on this network.",
    test: ({ facts }) => facts.kind === 'account' && facts.usdc.issuer !== null && facts.account === facts.usdc.issuer,
    reason: () => 'This is the USDC issuer account itself, not a payee. USDC sent to its issuer is taken out of circulation.',
  },
  {
    id: 'no_usdc_trustline',
    verdict: 'DENY',
    when: "The account exists and holds no trustline to Circle's USDC issuer on this network.",
    test: ({ facts }) => isLiveAccount(facts) && facts.usdc.trustline === false && facts.account !== facts.usdc.issuer,
    reason: () => "This account has no trustline to Circle's USDC, so it cannot receive USDC and a payment would fail.",
  },
  {
    id: 'usdc_trustline_not_authorized',
    verdict: 'DENY',
    when: 'The account holds the USDC trustline, and the issuer has not authorized it (or has revoked it).',
    test: ({ facts }) => isLiveAccount(facts) && facts.usdc.trustline === true && facts.usdc.authorized === false,
    reason: () => 'The USDC trustline of this account is not authorized by the issuer, so a USDC payment to it would fail.',
  },
  {
    id: 'payee_is_usdc_contract',
    verdict: 'DENY',
    when: 'The address is the Circle USDC token contract of this network.',
    test: ({ facts }) => facts.kind === 'contract' && facts.contract?.isCircleUsdc === true,
    reason: () => 'This is the USDC token contract itself, not someone who can be paid. USDC sent to it has no owner who can move it.',
  },
  {
    id: 'contract_not_found',
    verdict: 'DENY',
    when: 'The address is a contract id and Soroban RPC finds no live contract instance at it.',
    test: ({ facts }) => facts.kind === 'contract' && facts.contract?.isCircleUsdc === false && facts.contract.exists === false,
    reason: () => 'No live contract exists at this address on this network.',
  },
  {
    id: 'read_failed',
    verdict: 'WARN',
    when: 'A read this check depends on (Horizon, Soroban RPC or the stellar.toml fetch) did not answer.',
    test: ({ reads }) => anyReadFailed(reads),
    reason: ({ reads }) => {
      const failed = (['horizon', 'rpc', 'toml'] as const).filter((k) => reads[k].status === 'failed')
      return `Not everything could be read (${failed.join(', ')}), so this answer is incomplete and cannot be an ALLOW. Ask again.`
    },
  },
  {
    id: 'unknown_contract',
    verdict: 'WARN',
    when: 'The address is a live contract that is not the Circle USDC contract. A contract carries no home_domain or account history this check can read.',
    test: ({ facts }) => facts.kind === 'contract' && facts.contract?.isCircleUsdc === false && facts.contract.exists === true,
    reason: () =>
      'This is a contract this check knows nothing about. A contract can hold USDC, but it names no home domain and this check cannot see who controls it.',
  },
  {
    id: 'account_age_unknown',
    verdict: 'WARN',
    when: 'The account exists and its age could not be established from Horizon.',
    test: ({ facts, reads }) => isLiveAccount(facts) && facts.ageDays === null && reads.horizon.status !== 'failed',
    reason: () => 'The age of this account could not be established from the history Horizon keeps.',
  },
  {
    id: 'account_too_young',
    verdict: 'WARN',
    when: `The account is younger than ${PAYEE_THRESHOLDS.minAccountAgeDays} days.`,
    test: ({ facts }) => isLiveAccount(facts) && facts.ageDays !== null && facts.ageDays < PAYEE_THRESHOLDS.minAccountAgeDays,
    reason: ({ facts }) =>
      facts.ageIsLowerBound
        ? `This account could only be shown to be at least ${facts.ageDays} day${facts.ageDays === 1 ? '' : 's'} old, short of the ${PAYEE_THRESHOLDS.minAccountAgeDays} days this check asks for.`
        : `This account is ${facts.ageDays} day${facts.ageDays === 1 ? '' : 's'} old, younger than the ${PAYEE_THRESHOLDS.minAccountAgeDays} days this check asks for.`,
  },
  {
    id: 'no_identity_evidence',
    verdict: 'WARN',
    when: "The account is not listed in its home domain's stellar.toml (no home_domain, no toml, or a toml that does not list it) AND nobody else has paid it.",
    test: ({ facts }) => isLiveAccount(facts) && !tomlMatches(facts) && !hasHistory(facts),
    reason: ({ facts }) => `Nothing on the ledger says who this account is: ${missingIdentity(facts)}.`,
  },
  {
    id: 'established_account',
    verdict: 'ALLOW',
    when: `Every read answered, the account exists, holds an authorized USDC trustline, is at least ${PAYEE_THRESHOLDS.minAccountAgeDays} days old, and either its home domain's stellar.toml lists it or someone else has paid it at least ${PAYEE_THRESHOLDS.minInboundPayments} time.`,
    test: ({ facts, reads }) =>
      !anyReadFailed(reads) && isLiveAccount(facts) && trustlineOk(facts) && oldEnough(facts) && (tomlMatches(facts) || hasHistory(facts)),
    reason: ({ facts }) => {
      const parts = [
        `This account exists, is ${facts.ageIsLowerBound ? 'at least ' : ''}${facts.ageDays} days old and holds an authorized USDC trustline.`,
      ]
      if (tomlMatches(facts)) parts.push(`The stellar.toml at ${facts.homeDomain} lists it.`)
      if (hasHistory(facts) && facts.payments) {
        parts.push(
          `It has received ${facts.payments.capped ? 'at least ' : ''}${facts.payments.received} payment${facts.payments.received === 1 ? '' : 's'} from ${facts.payments.distinctSenders} other sender${facts.payments.distinctSenders === 1 ? '' : 's'}.`,
        )
      }
      if (!tomlMatches(facts)) parts.push(`Note: ${facts.homeDomain ? `the stellar.toml at ${facts.homeDomain} does not confirm it` : 'it names no home_domain'}, so no domain stands behind it.`)
      return parts.join(' ')
    },
  },
]

/** The table as published: the same rules without their functions. */
export function publishedRules(fired: ReadonlySet<string> = new Set()): { id: string; verdict: PayeeVerdict; when: string; fired: boolean }[] {
  return PAYEE_RULES.map((r) => ({ id: r.id, verdict: r.verdict, when: r.when, fired: fired.has(r.id) }))
}

/** Pure: facts and read statuses in, verdict and reasons out. */
export function decide(x: RuleInput): { verdict: PayeeVerdict; reasons: string[]; fired: string[] } {
  const fired = PAYEE_RULES.filter((r) => r.test(x))
  const deny = fired.filter((r) => r.verdict === 'DENY')
  const warn = fired.filter((r) => r.verdict === 'WARN')
  const allow = fired.filter((r) => r.verdict === 'ALLOW')
  if (deny.length) return { verdict: 'DENY', reasons: deny.map((r) => r.reason(x)), fired: deny.map((r) => r.id) }
  if (warn.length) return { verdict: 'WARN', reasons: warn.map((r) => r.reason(x)), fired: warn.map((r) => r.id) }
  if (allow.length) return { verdict: 'ALLOW', reasons: allow.map((r) => r.reason(x)), fired: allow.map((r) => r.id) }
  // Never ALLOW by default: an answer no rule explains is not an approval.
  return { verdict: 'WARN', reasons: ['No rule of this check matched what was read, so it does not approve this payee.'], fired: [] }
}

// ── stellar.toml ─────────────────────────────────────────────────────────────────────

const HOST_LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/

/**
 * The stellar.toml URL for a home_domain, or the reason it is not fetched. Pure.
 *
 * A home_domain is up to 32 bytes of anything the account owner chose to write. Only a plain
 * public DNS name passes: no scheme, port, path, userinfo, brackets or whitespace, at least two
 * labels, and a last label that is not a number, because a URL parser reads a last label of
 * digits, or of 0x and hex digits, as an IPv4 address (127.1, 1.2.3.0x4, 2130706433). A last
 * label of hex letters alone is a name, not a number (de, ca, be, ee, cc). The names a private
 * network answers to are refused by name; what a public-looking name RESOLVES to is checked
 * later, inside the connection's own lookup.
 */
export function tomlUrlFor(homeDomain: string): { url: string } | { refused: string } {
  const raw = homeDomain
  if (!raw || raw.length > 64 || raw !== raw.trim()) return { refused: 'the home_domain is empty, too long or padded' }
  const host = raw.toLowerCase().replace(/\.$/, '')
  if (!/^[a-z0-9.-]+$/.test(host)) return { refused: 'the home_domain is not a plain host name' }
  const labels = host.split('.')
  if (labels.length < 2 || !labels.every((l) => HOST_LABEL.test(l))) return { refused: 'the home_domain is not a public domain name' }
  const tld = labels[labels.length - 1] as string
  if (!/[a-z]/.test(tld) || /^0x/.test(tld)) return { refused: 'the home_domain reads as an IP address' }
  if (['localhost', 'local', 'internal', 'lan', 'home', 'corp', 'intranet', 'onion', 'arpa', 'test', 'invalid', 'example'].includes(tld)) {
    return { refused: 'the home_domain points at a private network' }
  }
  return { url: `https://${host}/.well-known/stellar.toml` }
}

/** True when the toml's top-level ACCOUNTS array holds the account. Comments are dropped first. */
export function tomlListsAccount(toml: string, account: string): boolean {
  const body = toml
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, ''))
    .join('\n')
  const m = /^[ \t]*ACCOUNTS[ \t]*=[ \t]*\[([^\]]*)\]/m.exec(body)
  if (!m) return false
  const listed = [...(m[1] as string).matchAll(/["']([A-Z2-7]{56})["']/g)].map((x) => x[1])
  return listed.includes(account)
}

async function readToml(homeDomain: string, account: string, tomlGet: TomlGet): Promise<{ toml: PayeeFacts['toml']; read: ReadStatus }> {
  const target = tomlUrlFor(homeDomain)
  if ('refused' in target) {
    // Refused before any network: a fact about the payee, not a failed read of ours.
    return { toml: { url: null, status: 'refused', listsAccount: null, detail: target.refused }, read: { status: 'skipped', host: null, detail: target.refused } }
  }
  const host = new URL(target.url).host
  let got: Awaited<ReturnType<TomlGet>>
  try {
    got = await tomlGet(target.url)
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e)
    return { toml: { url: target.url, status: 'unreadable', listsAccount: null, detail }, read: { status: 'failed', host, detail } }
  }
  if ('refused' in got) {
    // The screen or the connection said no. That the host resolves privately, does not resolve
    // or does not answer is the payee's domain failing, and it leaves the question unanswered:
    // it counts as a failed read, so it can never end in ALLOW on the toml alone.
    return { toml: { url: target.url, status: 'unreadable', listsAccount: null, detail: got.refused }, read: { status: 'failed', host, detail: got.refused } }
  }
  if (got.status === 404 || got.status === 410) {
    return { toml: { url: target.url, status: 'not_found', listsAccount: false, detail: `HTTP ${got.status}` }, read: { status: 'ok', host, detail: null } }
  }
  if (got.status !== 200) {
    // A redirect is never followed, and any other status is not a toml.
    const detail = got.status >= 300 && got.status < 400 ? `HTTP ${got.status}: redirects are not followed` : `HTTP ${got.status}`
    return { toml: { url: target.url, status: 'unreadable', listsAccount: null, detail }, read: { status: 'failed', host, detail } }
  }
  const lists = tomlListsAccount(got.body, account)
  return { toml: { url: target.url, status: lists ? 'listed' : 'not_listed', listsAccount: lists, detail: null }, read: { status: 'ok', host, detail: null } }
}

// ── Horizon ──────────────────────────────────────────────────────────────────────────

type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {})
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null)
const records = (v: unknown): Json[] => {
  const r = obj(obj(v)._embedded).records
  return Array.isArray(r) ? r.map(obj) : []
}

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    // Never the raw text: an RPC url can come from the environment and carry a key.
    return UNPARSEABLE_HOST
  }
}
const UNPARSEABLE_HOST = 'unparseable-url'

/** The Circle USDC of this network, from the registry: classic issuer and SAC contract. */
export function circleUsdc(chain: ChainDescriptor): { issuer: string | null; contract: string | null } {
  const t = chain.settlementTokens?.find((x) => x.symbol === 'USDC')
  const issuer = t?.classicAsset?.split(':')[1] ?? null
  return { issuer, contract: t?.address ?? null }
}

class ReadFailed extends Error {}

async function horizonGet(fetcher: PayeeHttpFetch, base: string, path: string): Promise<{ status: number; body: unknown }> {
  let res: Awaited<ReturnType<PayeeHttpFetch>>
  try {
    res = await fetcher(`${base}${path}`, { headers: { accept: 'application/json' } })
  } catch (e) {
    throw new ReadFailed(`${path.split('?')[0]}: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (res.status === 404) return { status: 404, body: null }
  if (res.status !== 200) throw new ReadFailed(`${path.split('?')[0]}: HTTP ${res.status}`)
  try {
    return { status: 200, body: await res.json() }
  } catch {
    throw new ReadFailed(`${path.split('?')[0]}: not JSON`)
  }
}

const daysBetween = (from: string, now: Date): number | null => {
  const t = Date.parse(from)
  return Number.isFinite(t) ? Math.max(0, Math.floor((now.getTime() - t) / 86_400_000)) : null
}

const PAYMENT_TYPES = new Set(['payment', 'path_payment', 'path_payment_strict_receive', 'path_payment_strict_send'])

/** One Horizon payment record as an inbound payment to `account`, or null. Pure. */
export function inboundOf(rec: Json, account: string, usdcIssuer: string | null): { from: string; at: string | null; usdc: boolean }[] {
  const type = str(rec.type)
  const at = str(rec.created_at)
  const isUsdc = (code: unknown, issuer: unknown) => code === 'USDC' && usdcIssuer !== null && issuer === usdcIssuer
  if (type && PAYMENT_TYPES.has(type)) {
    const from = str(rec.from)
    if (rec.to === account && from && from !== account) return [{ from, at, usdc: isUsdc(rec.asset_code, rec.asset_issuer) }]
    return []
  }
  if (type === 'account_merge') {
    const from = str(rec.account)
    return rec.into === account && from && from !== account ? [{ from, at, usdc: false }] : []
  }
  if (type === 'invoke_host_function') {
    // A Soroban transfer of a classic asset (how x402 pays USDC) shows here as a balance change.
    const changes = Array.isArray(rec.asset_balance_changes) ? rec.asset_balance_changes.map(obj) : []
    const out: { from: string; at: string | null; usdc: boolean }[] = []
    for (const c of changes) {
      const from = str(c.from)
      if (c.type === 'transfer' && c.to === account && from && from !== account) out.push({ from, at, usdc: isUsdc(c.asset_code, c.asset_issuer) })
    }
    return out
  }
  // create_account is the account's own funding, not a payment someone made to an existing payee.
  return []
}

async function readAccount(
  chain: ChainDescriptor,
  account: string,
  facts: PayeeFacts,
  reads: PayeeReads,
  fetcher: PayeeHttpFetch,
  tomlGet: TomlGet,
  now: Date,
): Promise<void> {
  const base = chain.horizonUrls?.[0]
  if (!base) {
    reads.horizon = { status: 'failed', host: null, detail: `${chain.id} declares no Horizon url` }
    return
  }
  reads.horizon.host = hostOf(base)
  const failures: string[] = []

  let acct: Json
  try {
    const r = await horizonGet(fetcher, base, `/accounts/${account}`)
    if (r.status === 404) {
      facts.exists = false
      reads.horizon = { status: 'ok', host: hostOf(base), detail: null }
      reads.toml = { status: 'skipped', host: null, detail: 'the account does not exist' }
      return
    }
    acct = obj(r.body)
  } catch (e) {
    reads.horizon = { status: 'failed', host: hostOf(base), detail: e instanceof Error ? e.message : String(e) }
    return
  }
  if (acct.account_id !== account && acct.id !== account) {
    reads.horizon = { status: 'failed', host: hostOf(base), detail: '/accounts: the answer is not this account' }
    return
  }
  facts.exists = true

  const balances = Array.isArray(acct.balances) ? acct.balances.map(obj) : []
  const line = balances.find((b) => b.asset_code === 'USDC' && facts.usdc.issuer !== null && b.asset_issuer === facts.usdc.issuer)
  facts.usdc.trustline = line !== undefined
  facts.usdc.authorized = line ? line.is_authorized === true : null
  facts.usdc.balance = line ? str(line.balance) : null
  facts.homeDomain = str(acct.home_domain)

  const ageRead = (async () => {
    const first = records((await horizonGet(fetcher, base, `/accounts/${account}/operations?order=asc&limit=1`)).body)[0]
    if (first && first.type === 'create_account' && first.account === account && str(first.created_at)) {
      facts.createdAt = str(first.created_at)
      facts.fundedBy = str(first.funder)
      facts.ageBasis = 'create_account'
      facts.ageIsLowerBound = false
    } else if (first && str(first.created_at)) {
      // Horizon's history starts after this account was made: it is at least this old.
      facts.createdAt = null
      facts.ageBasis = 'earliest_retained_operation'
      facts.ageIsLowerBound = true
      facts.ageDays = daysBetween(first.created_at as string, now)
      return
    } else {
      // No operation retained at all. An account's sequence number starts at its creation
      // ledger shifted left 32 bits and only ever grows, so sequence >> 32 is a ledger at or
      // after its creation, and that ledger's close time is a sound lower bound on its age.
      let ledger = 0n
      try {
        ledger = BigInt(str(acct.sequence) ?? '0') >> 32n
      } catch {
        ledger = 0n
      }
      if (ledger <= 0n) return
      const l = await horizonGet(fetcher, base, `/ledgers/${ledger}`)
      const closed = l.status === 200 ? str(obj(l.body).closed_at) : null
      if (!closed) return
      facts.ageBasis = 'sequence_ledger'
      facts.ageIsLowerBound = true
      facts.ageDays = daysBetween(closed, now)
      return
    }
    facts.ageDays = facts.createdAt ? daysBetween(facts.createdAt, now) : null
  })().catch((e: unknown) => {
    failures.push(e instanceof Error ? e.message : String(e))
  })

  const paymentsRead = (async () => {
    const senders = new Set<string>()
    let received = 0
    let usdcReceived = 0
    let firstAt: string | null = null
    let lastAt: string | null = null
    let scanned = 0
    let capped = false
    let cursor = ''
    for (let page = 0; page < PAYEE_THRESHOLDS.paymentMaxPages; page += 1) {
      const q = `/accounts/${account}/payments?order=asc&limit=${PAYEE_THRESHOLDS.paymentPageLimit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`
      const recs = records((await horizonGet(fetcher, base, q)).body)
      scanned += recs.length
      for (const rec of recs) {
        for (const p of inboundOf(rec, account, facts.usdc.issuer)) {
          received += 1
          if (p.usdc) usdcReceived += 1
          senders.add(p.from)
          if (p.at && !firstAt) firstAt = p.at
          if (p.at) lastAt = p.at
        }
      }
      const last = recs[recs.length - 1]
      const next = last ? str(last.paging_token) : null
      if (recs.length < PAYEE_THRESHOLDS.paymentPageLimit || !next) break
      cursor = next
      if (page === PAYEE_THRESHOLDS.paymentMaxPages - 1) capped = true
    }
    facts.payments = { received, usdcReceived, distinctSenders: senders.size, firstReceivedAt: firstAt, lastReceivedAt: lastAt, operationsScanned: scanned, capped }
  })().catch((e: unknown) => {
    failures.push(e instanceof Error ? e.message : String(e))
  })

  const tomlRead = (async () => {
    if (!facts.homeDomain) return
    const t = await readToml(facts.homeDomain, account, tomlGet)
    facts.toml = t.toml
    reads.toml = t.read
  })()

  await Promise.all([ageRead, paymentsRead, tomlRead])
  reads.horizon = failures.length
    ? { status: 'failed', host: hostOf(base), detail: failures.join('; ') }
    : { status: 'ok', host: hostOf(base), detail: null }
}

// ── Soroban RPC ──────────────────────────────────────────────────────────────────────

async function readContract(
  chain: ChainDescriptor,
  contractId: string,
  facts: PayeeFacts,
  reads: PayeeReads,
  fetcher: PayeeHttpFetch,
  env: NodeJS.ProcessEnv,
): Promise<void> {
  const info = facts.contract
  if (!info) return
  let urls: string[]
  let key: string
  try {
    urls = stellarRpcUrls(chain, env)
    key = xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(contractId).toScAddress(),
        key: xdr.ScVal.scvLedgerKeyContractInstance(),
        durability: xdr.ContractDataDurability.persistent,
      }),
    ).toXDR('base64')
  } catch (e) {
    reads.rpc = { status: 'failed', host: null, detail: e instanceof Error ? e.message : String(e) }
    return
  }
  const errors: string[] = []
  for (const url of urls) {
    try {
      const res = await fetcher(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getLedgerEntries', params: { keys: [key] } }),
      })
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`)
      const result = obj(obj(await res.json()).result)
      if (!Array.isArray(result.entries)) throw new Error('no entries in the answer')
      const entry = obj(result.entries[0])
      if (result.entries.length === 0) {
        info.exists = false
      } else {
        const stored = xdr.expectUnionVariant(xdr.LedgerEntryData.fromXDR(String(entry.xdr), 'base64'), 'contractData').contractData.val
        const exe = xdr.expectUnionVariant(stored, 'scvContractInstance').instance.executable
        info.exists = true
        if (exe.type === 'contractExecutableWasm') {
          info.executable = 'wasm'
          info.wasmHash = Buffer.from(exe.wasmHash.toBytes()).toString('hex')
        } else if (exe.type === 'contractExecutableStellarAsset') {
          info.executable = 'stellar_asset'
        }
        info.liveUntilLedger = typeof entry.liveUntilLedgerSeq === 'number' ? entry.liveUntilLedgerSeq : null
      }
      facts.exists = info.exists
      reads.rpc = { status: 'ok', host: hostOf(url), detail: null }
      return
    } catch (e) {
      const host = hostOf(url)
      // A url that does not parse makes fetch quote it in its message; say only that much.
      errors.push(`${host}: ${host === UNPARSEABLE_HOST ? 'not a url' : e instanceof Error ? e.message : String(e)}`)
    }
  }
  reads.rpc = { status: 'failed', host: urls[0] ? hostOf(urls[0]) : null, detail: errors.join('; ') }
}

// ── the check ────────────────────────────────────────────────────────────────────────

export type PayeeCheckResult = {
  verdict: PayeeVerdict
  reasons: string[]
  facts: PayeeFacts
  rules: ReturnType<typeof publishedRules>
  network: string
  chainId: string
  realMoney: boolean
  checkedAt: string
  source: 'live'
  reads: PayeeReads
  explorer: string | null
  caveats: string[]
}

export const PAYEE_CAVEATS: readonly string[] = [
  'A basic check from public ledger reads. It is not identity verification, not a sanctions screen and not a reputation score.',
  'Inbound payments can be made by the payee from a second account, and a stellar.toml proves control of a domain, nothing about the people behind it.',
  'Counts cover only the history Horizon keeps and the first pages read; when capped is true they are lower bounds.',
  'A verdict describes the moment of checkedAt. Trustlines, authorization and home_domain can change in the next ledger.',
]

const skipped = (detail: string): ReadStatus => ({ status: 'skipped', host: null, detail })

/**
 * Check one payee on one Stellar network. Never throws for anything the network or the payee
 * can do: a failed read is reported in `reads` and caps the verdict at WARN.
 */
export async function checkStellarPayee(chain: ChainDescriptor, input: string, deps: PayeeCheckDeps = {}): Promise<PayeeCheckResult> {
  if (chain.ecosystem !== 'stellar') throw new Error(`${chain.id} is not a Stellar chain`)
  const now = (deps.now ?? (() => new Date()))()
  const fetcher = deps.fetch ?? defaultFetch(deps.timeoutMs ?? 8000)
  const tomlGet = deps.tomlGet ?? defaultTomlGet
  const env = deps.env ?? process.env
  const account = input.trim()
  const usdc = circleUsdc(chain)
  const kind: PayeeFacts['kind'] =
    account.length <= PAYEE_THRESHOLDS.maxAccountChars && isAccountId(account) ? 'account' : account.length <= PAYEE_THRESHOLDS.maxAccountChars && isContractId(account) ? 'contract' : 'invalid'

  const facts: PayeeFacts = {
    kind,
    account: kind === 'invalid' ? account.slice(0, 64) : account,
    exists: null,
    createdAt: null,
    ageDays: null,
    ageBasis: null,
    ageIsLowerBound: false,
    fundedBy: null,
    usdc: { issuer: usdc.issuer, contract: usdc.contract, trustline: null, authorized: null, balance: null },
    homeDomain: null,
    toml: { url: null, status: 'skipped', listsAccount: null, detail: null },
    payments: null,
    contract: kind === 'contract' ? { isCircleUsdc: usdc.contract !== null && account === usdc.contract, exists: null, executable: null, wasmHash: null, liveUntilLedger: null } : null,
    thresholds: PAYEE_THRESHOLDS,
  }
  const reads: PayeeReads = {
    horizon: skipped(kind === 'account' ? 'not read yet' : kind === 'contract' ? 'a contract is not a Horizon account' : 'the address is not valid'),
    rpc: skipped(kind === 'contract' ? 'not read yet' : kind === 'account' ? 'account facts come from Horizon' : 'the address is not valid'),
    toml: skipped(kind === 'account' ? 'the account names no home_domain' : kind === 'contract' ? 'a contract has no home_domain' : 'the address is not valid'),
  }

  if (kind === 'account') await readAccount(chain, account, facts, reads, fetcher, tomlGet, now)
  else if (kind === 'contract') await readContract(chain, account, facts, reads, fetcher, env)

  const decision = decide({ facts, reads })
  return {
    verdict: decision.verdict,
    reasons: decision.reasons,
    facts,
    rules: publishedRules(new Set(decision.fired)),
    network: chain.caip2,
    chainId: chain.id,
    realMoney: !chain.testnet,
    checkedAt: now.toISOString(),
    source: 'live',
    reads,
    explorer: kind === 'invalid' ? null : addressUrl(chain, account),
    caveats: [...PAYEE_CAVEATS],
  }
}
