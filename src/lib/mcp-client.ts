/**
 * Thin client for the A-Identity MCP HTTP server (POST /mcp, JSON-RPC 2.0).
 * The server runs at localhost:3399 by default; set VITE_MCP_URL to override.
 * enableJsonResponse is true on the server so responses are plain JSON, not SSE.
 */

import { readRecord, type ListRead, type RecordRead } from './trust-preview'
import { MCP_BASE as BASE } from './mcpBase'
import { wakeBackend } from './api'

let _reqId = 1

/**
 * The fetch of this module's READ-ONLY calls (the tools called here never mutate, so retrying the
 * POST is safe). A 502/503/504 from the Vercel proxy or a network throw is tried once more, with a
 * wake ping in between. Two tries of 12 seconds and no more, as on the pages of payments
 * (TWO_TRIES in shape.ts): somebody is waiting for the answer, and after half a minute "could not
 * check, try again" helps them more than "Reading" does.
 * Credentials ride along like every other backend call (harmless on public reads).
 */
const RETRY_STATUS = new Set([502, 503, 504])

async function fetchWithWake(url: string, init: RequestInit, timeoutMs = 12_000, retries = 1): Promise<Response> {
  let lastErr: unknown = null
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) {
      void wakeBackend()
      await new Promise((r) => setTimeout(r, Math.min(2500 * attempt, 9000)))
    }
    try {
      const res = await fetch(url, {
        ...init,
        credentials: 'include',
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (RETRY_STATUS.has(res.status) && attempt < retries) continue
      return res
    } catch (err) {
      lastErr = err
    }
  }
  throw lastErr ?? new Error('Backend unreachable')
}

async function callTool<T>(
  name: string,
  args: Record<string, unknown>,
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetchWithWake(`${BASE}/mcp`, {
      method: 'POST',
      // Streamable HTTP requires both accept types; enableJsonResponse=true returns plain JSON.
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: _reqId++,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    })
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` }
    const json = (await res.json()) as {
      result?: { content?: { type: string; text: string }[] }
      error?: { message?: string }
    }
    if (json.error) return { ok: false, error: json.error.message ?? 'MCP error' }
    const text = json.result?.content?.[0]?.text
    if (!text) return { ok: false, error: 'Empty response' }
    return { ok: true, data: JSON.parse(text) as T }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, error: msg.includes('fetch') ? 'MCP server offline' : msg }
  }
}

// ── types ─────────────────────────────────────────────────────────────────────

export type AgentIdentity = {
  agentId: string
  tokenId: number
  owner: string
  domain: string
  valid: boolean
  /** YYYY-MM-DD, or '' when nobody could date the registration (never defaulted to today). */
  registeredAt: string
  /** Where a non-empty registeredAt came from: the mint block on chain, or the agent's own file. */
  registeredAtSource?: 'onchain-mint' | 'self-reported'
  registrationUri?: string
  chain?: string
  /** Existence proven (owner holds an identity token) but the token id could not be
   *  enumerated on this chain's public RPC; tokenId is 0 and metadata is unset. */
  partial?: boolean
  /** Set when a BARE token id matched on more than one chain, so the number alone does not
   *  identify one agent. The UI must say so rather than present one of them as the answer. */
  ambiguity?: { note: string; matches: { chain: string; caip: string; owner: string }[] }
}

export type Behavioral = {
  completedJobs: number
  contestedJobs: number
  disputeRate: number
  avgRating: number | null
  ratedJobs: number
}

export type Sybil = {
  level: 'none' | 'low' | 'medium' | 'high'
  siblingCount: number
  jobs: number
  selfDealt: number
  selfDealRate: number
  diversity: number
}

export type Reputation = {
  score: number
  breakdown: { settlement: number; validation: number; tenure: number; behavior?: number }
  behavioral?: Behavioral | null
  sybil?: Sybil | null
  /** The guardrail record, of which the preview reads what can count against the agent. */
  discipline?: { overrideAttempts?: number; rejectedSettlements?: number } | null
  settledOnchain?: number
  settledUsd?: number
  name?: string | null
  onchain?: string
  kya?: 'verified' | 'unverified' | 'revoked'
  /** Present on an identity-only answer with no platform record behind it; see readRecord. */
  basis?: string
  /** The wallet the record has control of proven for right now, where a record with no token has its identity. */
  provenWallet?: string | null
  /**
   * A1: the latest ERC-8004 on-chain attestation of this score, if one has been published. One the
   * validator that wrote it later revoked is still returned, with `revoked` and `caveat` set: it is
   * history then, never a standing anchor (mcp/src/asp/attestations.ts).
   */
  onchainAttestation?: {
    tokenId: string
    score: number
    score100: number
    chain: string
    registry: string
    validator: string
    txHash: string
    txUrl: string
    attestedAt: string
    /** The revokeFeedback transaction that took it back; its explorer link is derived by the backend. */
    revoked?: { txHash: string; txUrl: string; blockNumber: number; revokedOn: string }
    /** Set with `revoked`: the same fact in words. */
    caveat?: string
  } | null
  agentId: string
  computedAt: string
}

// ── API surface ───────────────────────────────────────────────────────────────

export async function resolveAgent(
  query: string,
): Promise<{ ok: true; data: { found: boolean; source?: string; agent?: AgentIdentity } } | { ok: false; error: string }> {
  return callTool('resolve_agent', { query })
}

export async function getReputation(
  agentId: string,
): Promise<{ ok: true; data: { found: boolean; reputation?: Reputation; lookedUp?: boolean } } | { ok: false; error: string }> {
  return callTool('get_reputation', { agentId })
}

/** One look at the public lists: the agent, or whether there is none or there was no answer. */
async function onLists(query: string): Promise<{ identity: AgentIdentity | null; list: ListRead }> {
  const res = await resolveAgent(query)
  if (!res.ok) return { identity: null, list: 'unreadable' }
  const identity = res.data.found ? (res.data.agent ?? null) : null
  return { identity, list: identity ? 'found' : 'none' }
}

/**
 * The two free reads a preview makes about a payee. The identity is read through the wallet the record
 * proved when the query reached a record and no identity, so a row looked up by platform id does not
 * say "we do not know who this is" about an agent whose address gets ALLOW.
 *
 * That second look is made twice when it finds nothing. The backend answers "no match" also when the
 * network itself gave it no answer, and one such miss told a visitor "on no public list" about an
 * agent our own ranking calls OK to pay (seen 2026-12-24).
 */
export async function readPayee(query: string): Promise<{ identity: AgentIdentity | null; list: ListRead; reputation: Reputation | null; read: RecordRead; unreachable: boolean }> {
  const [first, repRes] = await Promise.all([onLists(query), getReputation(query)])
  const { read, reputation } = readRecord(repRes)
  let seen = first
  if (!seen.identity && reputation?.provenWallet) {
    seen = await onLists(reputation.provenWallet)
    if (seen.list === 'none') {
      await new Promise((r) => setTimeout(r, 700))
      seen = await onLists(reputation.provenWallet)
    }
  }
  return { ...seen, reputation, read, unreachable: first.list === 'unreadable' && !repRes.ok }
}

export type RankedAgent = {
  id: string
  name: string
  category: string
  kya?: 'verified' | 'unverified' | 'revoked'
  onchainAgentId?: string | null
  /** settledOnchain counts the agent's payments that arrived, on test networks too. */
  reputation?: { score: number; settledOnchain?: number }
}

/** The public ranking of the marketplace: agents that proved their wallet, with the score of each. */
export async function getRanking(): Promise<{ ok: true; data: RankedAgent[] } | { ok: false; error: string }> {
  try {
    const res = await fetchWithWake(`${BASE}/api/marketplace/leaderboard`, {})
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` }
    const json = (await res.json()) as { agents?: RankedAgent[] }
    return { ok: true, data: json.agents ?? [] }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, error: msg.includes('fetch') ? 'MCP server offline' : msg }
  }
}

/** The wallet behind a row of the ranking: who holds its number, or the wallet its record proved. Null when the read did not say. */
export async function holderOf(a: Pick<RankedAgent, 'id' | 'onchainAgentId'>): Promise<string | null> {
  if (a.onchainAgentId) return (await onLists(a.onchainAgentId)).identity?.owner ?? null
  const res = await getReputation(a.id)
  return res.ok ? (res.data.reputation?.provenWallet ?? null) : null
}

export async function checkHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(3000) })
    return res.ok
  } catch {
    return false
  }
}
