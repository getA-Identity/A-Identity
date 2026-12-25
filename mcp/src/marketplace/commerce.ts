/**
 * Commerce merchant verification - the trust check agentic-commerce protocols skip.
 *
 * ACP/UCP-style checkout flows anchor trust in the USER's approval: nothing in the
 * protocol verifies WHO the merchant-side agent is before money moves. This module
 * fills that gap: given a merchant URL and/or an agent id, it discovers the merchant's
 * /.well-known agent card (SSRF-guarded), resolves its ERC-8004 identity with a live
 * on-chain read, reads this platform's view (KYA state, reputation, Sybil flag), and
 * returns ALLOW / WARN / DENY with every triggered reason - so a buyer agent can
 * refuse a checkout BEFORE authorizing payment, not dispute it after.
 *
 * Free and read-only by construction: no keys, no state writes, no metering. The
 * verdict ladder mirrors the published risk methodology (asp/proof.ts /methodology:
 * DENY on revoked KYA / wash reputation / reputation < 200 on an agent whose record holds evidence
 * against it; WARN on no on-chain identity / no platform history / reputation < 500 / unattested
 * KYA, because a low score alone is not evidence that a merchant is bad) but deliberately does NOT import
 * the paid ASP tool code paths, so this free surface can never drift the paid product.
 * The thresholds are pinned by commerce.test.ts instead.
 */
import type { AgentIdentity } from '../data.js'
import { signedFetch } from '../identity/bot-auth.js'
import { AGENT_DOCUMENT_MAX_BYTES, readTextBounded } from '../lib/bounded-body.js'
import { createIdentityProvider } from '../identity/erc8004.js'
import { isReadableDocumentUrl, publicFetch } from '../lib/public-fetch.js'
import { parseJsonBounded } from '../lib/json-text.js'
import type { KyaStatus } from './marketplace.js'
import { adverseRecordFrom } from '../asp/risk.js'

// ── verdict ladder ────────────────────────────────────────────────────────────

export type MerchantVerdict = 'ALLOW' | 'WARN' | 'DENY'
export type MerchantReason = { code: string; severity: 'deny' | 'warn' | 'info'; detail: string }

/** Thresholds mirroring the published /methodology (see docstring above; pinned by tests). */
const REP_DENY_BELOW = 200
const REP_WARN_BELOW = 500
/** risk_check's high-value line, which this check names and does not apply: it has no amount. */
const REP_HIGHVALUE_MIN = 400
const HIGH_VALUE_USD = 100

/** The 0-1000 score mapped onto the methodology's bands: <200 low, <500 moderate, else strong. */
export function reputationBand(score: number): 'low' | 'moderate' | 'strong' {
  if (score < REP_DENY_BELOW) return 'low'
  if (score < REP_WARN_BELOW) return 'moderate'
  return 'strong'
}

/** The real, already-gathered signals the verdict is computed from. Pure input, no I/O. */
export type MerchantSignals = {
  /** A resolvable on-chain ERC-8004 identity was found for the merchant agent. */
  identityFound: boolean
  /** The platform's KYA state for the agent; null when the platform has no view. */
  kya: KyaStatus | null
  /** The platform's 0-1000 reputation score; null when the platform has no view. */
  reputationScore: number | null
  /** The platform's Sybil / wash-reputation flag; null when the platform has no view. */
  sybil: 'none' | 'low' | 'medium' | 'high' | null
  /**
   * Does the platform record hold evidence against the agent? See adverseRecordFrom. false: a low
   * score is a WARN. true, null or absent: a low score is a DENY, so what was not read stays strict.
   */
  adverseRecord?: boolean | null
  /** Jobs a client refunded or disputed. Named in the reasons and never a DENY: see adverseRecordFrom. */
  contestedJobs?: number
  /** Manifest discovery outcome: requested = a url was given at all. */
  manifest: { requested: boolean; found: boolean; unreachable: boolean }
}

/**
 * The pure verdict ladder. Evaluated in a fixed order; every triggered reason is
 * listed and the FIRST DECISIVE one wins (any deny reason forces DENY, else any
 * warn reason forces WARN, else ALLOW). Reasons keep ladder order, so reasons[0]
 * is always the reason that decided the verdict.
 */
export function computeMerchantVerdict(s: MerchantSignals): { verdict: MerchantVerdict; reasons: MerchantReason[] } {
  const deny: MerchantReason[] = []
  const warn: MerchantReason[] = []
  // Revoked and Sybil high are held against it, so "holds nothing against it" would be false there.
  const heldAgainstIt = s.kya === 'revoked' || s.sybil === 'high'
  const contested = s.contestedJobs ?? 0

  if (s.kya === 'revoked') {
    deny.push({ code: 'kya_revoked', severity: 'deny', detail: 'KYA has been REVOKED - this agent is flagged as an incident (compromised key or repeated disputes)' })
  }
  if (s.sybil === 'high') {
    deny.push({ code: 'sybil_high', severity: 'deny', detail: 'Reputation appears Sybil / wash-traded - most of its jobs were hired by its own operator, not independent buyers' })
  }
  if (s.reputationScore !== null && s.reputationScore < REP_DENY_BELOW && s.adverseRecord !== false) {
    deny.push({ code: 'low_reputation', severity: 'deny', detail: `Reputation ${s.reputationScore} is below the safe threshold (${REP_DENY_BELOW})${s.adverseRecord === true ? ', and our record of it holds evidence against it' : ''}` })
  }

  if (!s.identityFound) {
    warn.push({ code: 'no_onchain_identity', severity: 'warn', detail: 'No on-chain identity (ERC-8004) was found for this merchant agent, so we do not know who is behind it. This does not mean it is bad, and it does not mean it is clean: we have no evidence at this address, and a merchant with a bad record can appear under a new one. Hold the payment for a person to approve, unless the owner has chosen to pay merchants like this' })
  }
  if (s.reputationScore !== null && s.reputationScore < REP_DENY_BELOW && s.adverseRecord === false && !heldAgainstIt) {
    warn.push({ code: 'low_reputation', severity: 'warn', detail: `Our record of this merchant agent ${contested > 0 ? 'holds no evidence against it' : 'holds nothing against it'}, and not enough to vouch for it: its reputation is ${s.reputationScore}, under ${REP_DENY_BELOW}` })
  }
  if (s.reputationScore !== null && s.reputationScore >= REP_DENY_BELOW && s.reputationScore < REP_WARN_BELOW) {
    warn.push({ code: 'moderate_reputation', severity: 'warn', detail: `Moderate reputation (${s.reputationScore}): not enough for us to vouch for it` })
  }
  if (s.kya === 'unclaimed') {
    warn.push({ code: 'kya_unclaimed', severity: 'warn', detail: 'This record was created from an on-chain agent by someone who does not control it - the owning party has never claimed it here, so nothing about it has been attested to us' })
  }
  if (s.kya === 'unverified') {
    warn.push({ code: 'kya_unverified', severity: 'warn', detail: 'Identity known but KYA (wallet-control) is not attested' })
  }
  if (s.sybil === 'medium') {
    warn.push({ code: 'sybil_medium', severity: 'warn', detail: 'Possible Sybil signals: partial same-operator hiring or low counterparty diversity' })
  }
  if (s.identityFound && s.reputationScore === null) {
    warn.push({ code: 'no_platform_history', severity: 'warn', detail: 'On-chain identity verified, but this platform has no reputation history to vouch for it' })
  }
  if (s.manifest.requested && s.manifest.unreachable) {
    warn.push({ code: 'manifest_unreachable', severity: 'warn', detail: 'The merchant site could not be reached to read its agent card (network failure or timeout)' })
  }
  if (s.manifest.requested && !s.manifest.unreachable && !s.manifest.found) {
    warn.push({ code: 'manifest_not_found', severity: 'warn', detail: 'No agent card at /.well-known/agent.json or agent-card.json - the merchant declares no agent interface' })
  }

  // Listed and never decisive: evidence at a score above the lines does not reach DENY, and a contest
  // costs the client nothing while we fund the escrow. A reader who checks the record must not find it
  // contradicts what we told them.
  const info: MerchantReason[] = []
  if (s.adverseRecord === true && s.reputationScore !== null && deny.length === 0) {
    const belowAmountLine = s.reputationScore < REP_HIGHVALUE_MIN ? ` A payment over $${HIGH_VALUE_USD} to it would be refused.` : ''
    info.push({ code: 'adverse_record', severity: 'info', detail: `Our record of this merchant agent holds evidence against it: rejected settlements or guardrail override attempts.${belowAmountLine}` })
  }
  if (contested > 0) {
    info.push({ code: 'contested_jobs', severity: 'info', detail: `Our record holds ${contested} job${contested === 1 ? '' : 's'} a client refunded or disputed. A contest costs the client nothing while we fund the escrow, so it lowers the score and is not counted as evidence.` })
  }

  if (deny.length > 0) return { verdict: 'DENY', reasons: [...deny, ...warn, ...info] }
  if (warn.length > 0) return { verdict: 'WARN', reasons: [...warn, ...info] }
  return {
    verdict: 'ALLOW',
    reasons: [{ code: 'verified_merchant', severity: 'info', detail: 'Verified on-chain identity, attested KYA, and strong reputation' }, ...info],
  }
}

// ── agent-card discovery + parsing ────────────────────────────────────────────

export type ParsedManifest = {
  name: string | null
  /** ERC-8004 registrations declared in the card, normalized (CAIP id and/or bare token id). */
  registrations: Array<{ caip?: string; agentId?: string; chain?: string }>
  /** Declared payment rails / agent endpoints (x402, mcp, amp), deduplicated labels. */
  rails: string[]
  /** Declared supported interfaces, when the card lists them. */
  interfaces: string[]
}

const asRecord = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const asString = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/**
 * Parse a fetched agent-card object into the summary the verdict and the caller use.
 * Tolerant by design: it reads the ERC-8004 A2A extension shape (registrations[]),
 * the A-Identity AMP manifest shape (agent.erc8004), and generic name/interface
 * fields, and returns null only when the object is not a JSON object at all.
 */
export function parseAgentManifest(data: unknown): ParsedManifest | null {
  const root = asRecord(data)
  if (!root) return null
  const agent = asRecord(root.agent)

  const name = asString(root.name) ?? asString(agent?.name)

  const registrations: ParsedManifest['registrations'] = []
  const rawRegs = Array.isArray(root.registrations) ? root.registrations : []
  for (const raw of rawRegs) {
    const reg = asRecord(raw)
    if (!reg) continue
    // ERC-8004 A2A extension: agentId (token id) + agentAddress (CAIP-10-ish string).
    const caip = asString(reg.agentAddress) ?? asString(reg.caip) ?? undefined
    const agentId = reg.agentId !== undefined && reg.agentId !== null ? String(reg.agentId) : undefined
    const chain = asString(reg.chain) ?? (reg.chainId !== undefined && reg.chainId !== null ? String(reg.chainId) : undefined)
    if (caip || agentId) registrations.push({ caip: caip ?? undefined, agentId, chain: chain ?? undefined })
  }
  // A-Identity AMP manifest: agent.erc8004 is the full CAIP id (or null pre-anchor).
  const ampErc8004 = asString(agent?.erc8004)
  if (ampErc8004) registrations.push({ caip: ampErc8004 })

  const rails = new Set<string>()
  // Explicit payment declarations keep their own labels: they are rails by definition.
  for (const hint of [root.payments, root.paymentMethods, root.rails]) {
    if (!Array.isArray(hint)) continue
    for (const entry of hint) {
      const label = asString(entry) ?? asString(asRecord(entry)?.name) ?? asString(asRecord(entry)?.uri)
      if (label) rails.add(label)
    }
  }
  // Everything else (endpoints, urls, interfaces, capability extensions, security schemes)
  // yields CANONICAL labels only, so an unrelated extension URI - e.g. the ERC-8004 spec
  // link many cards carry - is not presented as a payment rail.
  // `services` alongside `endpoints`: ERC-8004 renamed that field on 2026-01-25, and a
  // card written against the current spec declares its rails under the new name. Reading
  // only the old one meant a spec-current merchant looked like it offered no rail at all.
  // Both are read because cards in the wild carry either.
  const railText = JSON.stringify([
    root.endpoints ?? null, root.services ?? null, root.url ?? null, agent?.endpoint ?? null,
    root.supportedInterfaces ?? null, root.interfaces ?? null,
    asRecord(root.capabilities)?.extensions ?? null, root.securitySchemes ?? null,
  ])
  if (/x402/i.test(railText)) rails.add('x402')
  if (/\bmcp\b|\/mcp/i.test(railText)) rails.add('mcp')
  if (asRecord(root.amp)) {
    rails.add('amp')
    if (/x402/i.test(JSON.stringify(root.amp))) rails.add('x402')
  }

  const rawInterfaces = Array.isArray(root.supportedInterfaces)
    ? root.supportedInterfaces
    : Array.isArray(root.interfaces)
      ? root.interfaces
      : []
  const interfaces = rawInterfaces
    .map((i) => asString(i) ?? asString(asRecord(i)?.protocol) ?? asString(asRecord(i)?.transport) ?? asString(asRecord(i)?.url))
    .filter((i): i is string => i !== null)

  return { name, registrations, rails: [...rails].sort(), interfaces }
}

export type DiscoveryResult = {
  /** A candidate answered with a parseable agent card. */
  found: boolean
  /** No candidate returned ANY http answer (every fetch threw / timed out). */
  unreachable: boolean
  /** The candidate URL the card was read from (null when not found). */
  url: string | null
  manifest: ParsedManifest | null
}

const WELL_KNOWN_PATHS = ['/.well-known/agent.json', '/.well-known/agent-card.json']

/**
 * Normalize a user-supplied merchant locator into an absolute URL string: a bare domain
 * gets https://, but an EXPLICIT non-http scheme (ftp://, file://, gopher://...) is kept
 * as-is so the http(s)-only guard rejects it - prefixing it would smuggle a forbidden
 * scheme past the check as a weird-but-fetchable https URL.
 */
export function normalizeMerchantUrl(raw: string): string {
  const trimmed = raw.trim()
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

/** Signed as ours, and sent the way every address somebody else chose is read. */
const cardFetch: typeof fetch = (input, init) => signedFetch(input, init, publicFetch)

/**
 * Discover the merchant's agent card: fetch the given URL (when it already points at a
 * .json document) and the two well-known paths on its origin. Every fetch is SSRF-guarded
 * (isReadableDocumentUrl, redirect:'error', 4s cap) and its body is read up to
 * AGENT_DOCUMENT_MAX_BYTES, because the URL is caller-controlled. 404s and non-JSON answers
 * (an SPA rewrite serving index.html for every path is common), and a document past the limit,
 * are tolerated as "no card", never as errors; `unreachable` is true only when NO candidate
 * produced an http answer at all.
 */
export async function discoverManifest(rawUrl: string, fetchImpl: typeof fetch = cardFetch): Promise<DiscoveryResult> {
  const base = new URL(normalizeMerchantUrl(rawUrl))
  const candidates: string[] = []
  if (base.pathname.endsWith('.json')) candidates.push(base.toString())
  for (const path of WELL_KNOWN_PATHS) candidates.push(new URL(path, base.origin).toString())

  let answered = false
  for (const candidate of [...new Set(candidates)]) {
    if (!isReadableDocumentUrl(candidate)) continue
    try {
      const res = await fetchImpl(candidate, {
        signal: AbortSignal.timeout(4000),
        redirect: 'error',
        headers: { accept: 'application/json' },
      })
      answered = true
      if (!res.ok) continue // 404 and friends are a normal "no card here"
      let data: unknown
      try {
        data = parseJsonBounded(await readTextBounded(res, AGENT_DOCUMENT_MAX_BYTES))
      } catch {
        continue // 200 with HTML (SPA catch-all), invalid JSON or an oversized document: not a card
      }
      const manifest = parseAgentManifest(data)
      if (manifest) return { found: true, unreachable: false, url: candidate, manifest }
    } catch {
      /* network error / timeout on this candidate; try the next */
    }
  }
  return { found: false, unreachable: !answered, url: null, manifest: null }
}

// ── the platform's view of the agent ──────────────────────────────────────────

/** The structural subset of agentReputation() the verdict needs (fakes supply the same). */
export type PlatformReputationView = {
  agentId: string
  name: string | null
  kya: KyaStatus
  score: number
  settledOnchain: number
  sybil?: { level: 'none' | 'low' | 'medium' | 'high' }
  behavioral?: { contestedJobs?: number }
  discipline?: { rejectedSettlements?: number; overrideAttempts?: number }
  /** 'registered': the record is anchored on chain, so the id reached an identity even if it was not read here. */
  onchain?: string
  /** The wallet the record has proved right now, which is where the on-chain identity of a record with no token is read. */
  provenWallet?: string | null
}

/**
 * Default platform lookup: try every identity query against the same read /api/reputation and
 * risk_check use (see reputationForQuery): a platform id, a token on the chain it names, or an address
 * the record proved. Nothing is read out of the digits a string happens to end in: an address ending in
 * chosen digits, or a partial identity's owned-by id, must not answer with another agent's record.
 * Imported lazily through the barrel so the stdio MCP entry stays free of platform state until the tool
 * is actually called.
 */
async function defaultPlatformView(queries: string[]): Promise<PlatformReputationView | null> {
  const { reputationForQuery } = await import('../platform.js')
  for (const q of queries) {
    const view = reputationForQuery(q)
    if (!('error' in view)) return view as unknown as PlatformReputationView
  }
  return null
}

// ── the check itself ──────────────────────────────────────────────────────────

export type MerchantCheckInput = { url?: string; agentId?: string }

export type MerchantCheckResult = {
  verdict: MerchantVerdict
  reasons: MerchantReason[]
  identity: {
    agentId: string
    tokenId: number
    owner: string
    chain: string
    domain: string
    partial?: boolean
  } | null
  manifest: {
    found: boolean
    url: string | null
    unreachable: boolean
    name?: string
    rails?: string[]
    interfaces?: string[]
    registrations?: ParsedManifest['registrations']
  } | null
  reputation: {
    platformAgentId: string
    name: string | null
    score: number
    band: 'low' | 'moderate' | 'strong'
    kya: KyaStatus
    sybil: 'none' | 'low' | 'medium' | 'high'
    settledOnchain: number
  } | null
  checkedAt: string
}

/**
 * How many of the registrations a card declares are looked up. The card is a document the request
 * named, and each lookup is several chain reads, made one after another until one resolves. A card
 * lists its agent once per chain, and the identity chains this server reads are far fewer.
 */
export const MERCHANT_LOOKUPS_MAX = 32

/** Injectable dependencies so the whole check unit-tests without any network. */
export type MerchantCheckDeps = {
  fetchImpl?: typeof fetch
  resolveIdentity?: (query: string) => Promise<AgentIdentity | null>
  platformView?: (queries: string[]) => Promise<PlatformReputationView | null>
}

/**
 * Verify a merchant-side agent before a checkout: discover its agent card (when a url
 * is given), resolve its ERC-8004 identity live (when an id is given or declared),
 * read the platform's KYA/reputation/Sybil view, and compute the verdict. Read-only:
 * creates no state, writes nothing, meters nothing. Invalid input (neither locator,
 * or an SSRF-rejected url) returns a clean { error } instead of throwing.
 */
export async function merchantCheck(
  input: MerchantCheckInput,
  deps: MerchantCheckDeps = {},
): Promise<MerchantCheckResult | { error: string }> {
  const url = typeof input.url === 'string' && input.url.trim() ? input.url.trim() : null
  const agentId = typeof input.agentId === 'string' && input.agentId.trim() ? input.agentId.trim() : null
  if (!url && !agentId) return { error: 'Provide a merchant url and/or an agentId to check' }

  // ── 1. discovery (SSRF-guarded; the guard also runs per-candidate inside) ──
  let discovery: DiscoveryResult | null = null
  if (url) {
    let normalized: string
    try {
      normalized = normalizeMerchantUrl(url)
      new URL(normalized)
    } catch {
      return { error: `Not a valid merchant url: ${url}` }
    }
    if (!isReadableDocumentUrl(normalized)) {
      return { error: 'Refusing to fetch that url: only public http(s) hosts are checked (no loopback, private ranges, or metadata endpoints)' }
    }
    discovery = await discoverManifest(normalized, deps.fetchImpl ?? cardFetch)
  }

  // ── 2. identity: the given id first, else the card's declared registrations ──
  const resolveIdentity =
    deps.resolveIdentity ?? ((q: string) => createIdentityProvider().resolve(q).catch(() => null))
  const declared = [...new Set((discovery?.manifest?.registrations ?? []).map((reg) => reg.caip ?? reg.agentId))].filter((id): id is string => Boolean(id))
  const identityQueries = [...new Set([...(agentId ? [agentId] : []), ...declared.slice(0, MERCHANT_LOOKUPS_MAX)])]
  let identity: AgentIdentity | null = null
  for (const q of identityQueries) {
    identity = await resolveIdentity(q)
    if (identity) break
  }

  // ── 3. the platform's view (KYA, reputation band, Sybil flag) ──
  // Not the bare token id: without its chain, that number can be an unrelated agent on another chain.
  const viewQueries = [...new Set([
    ...identityQueries,
    ...(identity ? [identity.agentId, identity.owner] : []),
  ])].filter(Boolean)
  const platformView = deps.platformView ?? defaultPlatformView
  const view = viewQueries.length ? await platformView(viewQueries) : null

  // A record with no token that proved its wallet has its identity there, so the same merchant does
  // not read as "no on-chain identity" by platform id and as identified by address.
  if (!identity && view?.provenWallet) identity = await resolveIdentity(view.provenWallet)

  // ── 4. verdict ──
  const { verdict, reasons } = computeMerchantVerdict({
    identityFound: identity !== null || view?.onchain === 'registered',
    kya: view?.kya ?? null,
    reputationScore: view ? view.score : null,
    sybil: view?.sybil?.level ?? null,
    adverseRecord: adverseRecordFrom(view),
    contestedJobs: view?.behavioral?.contestedJobs ?? 0,
    manifest: {
      requested: discovery !== null,
      found: discovery?.found ?? false,
      unreachable: discovery?.unreachable ?? false,
    },
  })
  // Said when it can matter: nothing resolved, and part of what the card declares was not looked up.
  if (!identity && declared.length > MERCHANT_LOOKUPS_MAX) {
    reasons.push({ code: 'registrations_not_all_read', severity: 'info', detail: `The agent card declares ${declared.length} registrations. Only the first ${MERCHANT_LOOKUPS_MAX} were looked up, and none of them resolved.` })
  }

  return {
    verdict,
    reasons,
    identity: identity
      ? {
          agentId: identity.agentId,
          tokenId: identity.tokenId,
          owner: identity.owner,
          chain: identity.chain,
          domain: identity.domain,
          ...(identity.partial ? { partial: true } : {}),
        }
      : null,
    manifest: discovery
      ? {
          found: discovery.found,
          url: discovery.url,
          unreachable: discovery.unreachable,
          ...(discovery.manifest?.name ? { name: discovery.manifest.name } : {}),
          ...(discovery.manifest?.rails.length ? { rails: discovery.manifest.rails } : {}),
          ...(discovery.manifest?.interfaces.length ? { interfaces: discovery.manifest.interfaces } : {}),
          ...(discovery.manifest?.registrations.length ? { registrations: discovery.manifest.registrations } : {}),
        }
      : null,
    reputation: view
      ? {
          platformAgentId: view.agentId,
          name: view.name ?? null,
          score: view.score,
          band: reputationBand(view.score),
          kya: view.kya,
          sybil: view.sybil?.level ?? 'none',
          settledOnchain: view.settledOnchain,
        }
      : null,
    checkedAt: new Date().toISOString(),
  }
}
