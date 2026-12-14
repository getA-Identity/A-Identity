/**
 * The audit trail (Phase 1.4): every decision, recorded.
 *
 * Pure and testable, like the rest of this module. Shaping, hashing, filtering and
 * capping live here; the state and its persistence live in platform.ts, so the decision
 * path stays a function and only one place touches storage.
 *
 * Two rules from ./README.md ("Snapshot minimization") are structural here, not
 * conventions someone has to remember:
 *
 *  1. The snapshot is NOT stored, only a hash of it. An account snapshot is holdings and
 *     buying power. Keeping it would turn an audit log into a financial dossier, and we
 *     do not need it: the hash proves which state a verdict was computed against, which
 *     is the whole point of auditing a decision.
 *  2. What is stored is bounded and truncated, so a caller cannot grow an entry without
 *     limit or smuggle a payload through a label.
 */
import { createHash } from 'node:crypto'
import type { AccountSnapshot, ActionKind, Decision, NormalizedIntent, Surface, Verdict } from './types.js'

/** What the human or the caller did after the verdict. Recorded separately, later. */
export type AuditOutcome =
  /** The action was carried out (ALLOW, or WARN a human confirmed). */
  | 'executed'
  /** The policy stopped it. */
  | 'blocked'
  /** WARN, still waiting on a human. */
  | 'awaiting_human'
  /** WARN, and nobody ever confirmed. */
  | 'abandoned'

/** The intent as recorded: the decision-relevant fields only, all bounded. */
export type AuditIntent = {
  kind: ActionKind
  notionalUsd: number
  side?: string
  symbol?: string
  assetClass?: string
  settingKey?: string
  cadence?: string
  label?: string
  /** Spend surface. Without these the receipt for a card purchase would not say which
   *  merchant or which card, which is most of what makes it a receipt. */
  merchant?: string
  mcc?: string
  cardId?: string
}

/**
 * Where the numbers in one decision came from.
 *
 * The shape lives HERE, in the pure module, and is filled in by whatever translated the
 * request (see ../callers/). That split is the point: an audit row has to be able to say
 * "this intent was produced by adapter X against venue Y", and it must be able to say it
 * without the decision core ever learning that venues exist. So this module owns the
 * FIELDS and nothing here knows a single venue name.
 *
 * `enforcement` is the honest part. It records what the mediating caller could actually
 * do if the verdict were DENY:
 *   process  the caller holds a real veto over the venue call (it starts the process)
 *   wrapper  the caller can only decline to make the call it was asked to make
 *   none     nothing we know of stood between the agent and the venue
 * Recording `none` is not a failure. Recording `process` when it was `none` would be.
 */
export type AuditProvenance = {
  /** The registered caller id, or null when the request arrived pre-normalized. */
  callerId: string | null
  /** The venue as that caller names it, or null on the pre-normalized path. */
  venue: string | null
  enforcement: 'process' | 'wrapper' | 'none'
  /** `direct` = the request already spoke NormalizedIntent. */
  intentSource: 'direct' | 'caller-adapter'
  snapshotSource: 'direct' | 'caller-adapter' | 'absent'
}

export type AuditEntry = {
  id: string
  /** ISO timestamp of the decision. */
  ts: string
  agentId: string
  surface: Surface
  intent: AuditIntent
  verdict: Verdict
  reasons: string[]
  codes: string[]
  policyId: string
  policyVersion: number
  /** sha256 of the canonical snapshot, or null when no snapshot was supplied. Proves
   *  which account state the verdict was computed against without storing it. */
  snapshotHash: string | null
  /** True when a rule could not be evaluated and failed closed. */
  unverifiable: boolean
  outcome: AuditOutcome
  /** Set when the outcome was updated after the fact. */
  outcomeAt?: string
  /** Post-trade evidence from the caller, e.g. a venue order id. Order history is the
   *  only proof an action happened, so an audit entry can be reconciled rather than
   *  trusted (the upstream tool calls this the order-evidence rule). */
  evidenceRef?: string
  /**
   * How many times someone tried to record this blocked action as executed. Refusing the
   * override is not enough on its own: an operator repeatedly trying to mark DENYed
   * actions as done is the single most informative behavioral signal we have, and it only
   * exists if we count the attempt instead of silently rejecting it.
   */
  overrideAttempts?: number
  /**
   * Where this decision's numbers came from. ABSENT on every row written before the
   * caller seam existed, and it stays absent: backfilling `direct` onto history would
   * invent a provenance nobody recorded, which is the one thing an audit trail may
   * never do. A reader must render a missing value as "not recorded", not as "direct".
   */
  caller?: AuditProvenance
}

const MAX_STR = 120
/** Longest action kind a row records. The kinds the surfaces define are one short word each. */
const MAX_KIND = 32
const trunc = (v: string | undefined, n = MAX_STR): string | undefined =>
  typeof v === 'string' && v.length ? v.slice(0, n) : undefined

/**
 * Sort a spend counter into key order, so an equivalent state built in a different
 * insertion order still hashes the same. Keys are kept verbatim: the engine looks up
 * `cardSpentTodayUsd[intent.cardId]` and `categorySpentTodayUsd[category]` exactly, so two
 * records differing only in key case really are two different states to a verdict.
 * `undefined` stays null rather than becoming `[]`, because "no counter supplied" is what
 * makes a spend rule fail closed and is not the same state as "counter supplied, empty".
 */
const canonicalCounters = (rec: Record<string, number> | undefined): [string, number][] | null =>
  rec === undefined ? null : Object.entries(rec).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))

/**
 * Hash a snapshot canonically: key order must not change the hash, or the same state
 * would produce two different hashes and reconciliation would be meaningless.
 *
 * The two spend counters were added after the first rows were written. Entries stored
 * before that carry a hash computed without them and CANNOT be re-verified against this
 * function: re-hashing their snapshot here yields a different digest even when the state
 * is untouched. Old rows keep their old hash and are not migrated or invalidated, so a
 * mismatch on a pre-existing row proves nothing about that row.
 */
export function hashSnapshot(snapshot: AccountSnapshot | undefined): string | null {
  if (!snapshot) return null
  const canonical = JSON.stringify({
    todayNotionalUsd: snapshot.todayNotionalUsd,
    portfolioValueUsd: snapshot.portfolioValueUsd ?? null,
    buyingPowerUsd: snapshot.buyingPowerUsd ?? null,
    cashAvailableUsd: snapshot.cashAvailableUsd ?? null,
    marginUsedUsd: snapshot.marginUsedUsd ?? null,
    accountType: snapshot.accountType ?? null,
    // Positions are sorted so an equivalent portfolio in a different order still hashes
    // the same. Only the fields a verdict can depend on are included.
    positions: [...snapshot.positions]
      .map((p) => ({ symbol: (p.symbol ?? '').toUpperCase(), shares: p.shares ?? null, valueUsd: p.valueUsd }))
      .sort((a, b) => (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0)),
    // The spend surface decides on these two: `cardOverCap` reads cardSpentTodayUsd and
    // `categoryOverLimit` reads categorySpentTodayUsd (see ./engine.ts). Leaving them out
    // meant a snapshot claiming $0 spent today and one claiming $999,999 hashed
    // identically, so the hash proved nothing about any spend verdict. Sorted by key for
    // the same reason positions are.
    cardSpentTodayUsd: canonicalCounters(snapshot.cardSpentTodayUsd),
    categorySpentTodayUsd: canonicalCounters(snapshot.categorySpentTodayUsd),
  })
  return `sha256:${createHash('sha256').update(canonical).digest('hex')}`
}

/** The default outcome implied by a verdict, before a human does anything. */
export function initialOutcome(verdict: Verdict): AuditOutcome {
  return verdict === 'DENY' ? 'blocked' : verdict === 'WARN' ? 'awaiting_human' : 'executed'
}

/** Shape one decision into a storable entry. Pure: the id and timestamp are passed in. */
export function buildAuditEntry(input: {
  id: string
  ts: string
  agentId: string
  intent: NormalizedIntent
  snapshot?: AccountSnapshot
  decision: Decision
  /** Optional, and optional forever: rows predating the caller seam carry none. */
  caller?: AuditProvenance
}): AuditEntry {
  const { intent, decision } = input
  // kind and notionalUsd are required by the type, and the type is a claim: the direct request
  // shape hands the caller's intent to the engine as it was sent, so a row can be asked to
  // record a kind that is not a string or an amount that is not a number. The engine has
  // refused such an action by then. What is stored of it is a short string and a number JSON
  // can write back, like every other field below.
  const sentKind: unknown = intent.kind
  const sentUsd: unknown = intent.notionalUsd
  const recorded: AuditIntent = {
    kind: (typeof sentKind === 'string' ? sentKind.slice(0, MAX_KIND) : 'unknown') as ActionKind,
    notionalUsd: typeof sentUsd === 'number' && Number.isFinite(sentUsd) ? sentUsd : 0,
  }
  const side = trunc(intent.side, 8)
  if (side) recorded.side = side
  const symbol = trunc(intent.symbol, 12)
  if (symbol) recorded.symbol = symbol.toUpperCase()
  const assetClass = trunc(intent.assetClass, 12)
  if (assetClass) recorded.assetClass = assetClass
  const settingKey = trunc(intent.settingKey, 32)
  if (settingKey) recorded.settingKey = settingKey.toLowerCase()
  const cadence = trunc(intent.cadence, 32)
  if (cadence) recorded.cadence = cadence
  const label = trunc(intent.label)
  if (label) recorded.label = label
  const merchant = trunc(intent.merchant, 60)
  if (merchant) recorded.merchant = merchant
  const mcc = trunc(intent.mcc, 8)
  if (mcc) recorded.mcc = mcc
  const cardId = trunc(intent.cardId, 60)
  if (cardId) recorded.cardId = cardId

  return {
    id: input.id,
    ts: input.ts,
    agentId: input.agentId,
    surface: decision.surface,
    intent: recorded,
    verdict: decision.verdict,
    // Bound the arrays too: a pathological policy could otherwise produce a huge entry.
    reasons: decision.reasons.slice(0, 20).map((r) => r.slice(0, 300)),
    codes: decision.codes.slice(0, 20),
    policyId: decision.policyId,
    policyVersion: decision.policyVersion,
    snapshotHash: hashSnapshot(input.snapshot),
    unverifiable: decision.unverifiable,
    outcome: initialOutcome(decision.verdict),
    // Spread rather than assigned, so an entry written without provenance has no `caller`
    // KEY at all. `caller: undefined` would serialize away anyway, but the difference
    // matters when reading: absent means nobody recorded it.
    ...(input.caller ? { caller: sanitizeProvenance(input.caller) } : {}),
  }
}

/** Bound the free-text fields, same as every other caller-supplied string in an entry. */
function sanitizeProvenance(p: AuditProvenance): AuditProvenance {
  return {
    callerId: trunc(p.callerId ?? undefined, 60) ?? null,
    venue: trunc(p.venue ?? undefined, 60) ?? null,
    enforcement: p.enforcement,
    intentSource: p.intentSource,
    snapshotSource: p.snapshotSource,
  }
}

/** Hard cap on stored entries per agent. Oldest are dropped first. */
export const MAX_AUDITS_PER_AGENT = 500

/** Rows returned when a caller does not ask for a specific number. */
export const DEFAULT_AUDIT_LIMIT = 100

/**
 * Trim an agent's entries to the cap, keeping the most recent. Returns a new array.
 * Bounded storage is not optional: this state is persisted as one JSON document.
 */
export function capAudits(entries: AuditEntry[], max = MAX_AUDITS_PER_AGENT): AuditEntry[] {
  return entries.length <= max ? entries : entries.slice(entries.length - max)
}

/**
 * Query entries: newest first, optionally only those at or after `since`, capped by
 * `limit`. An unparseable `since` is ignored rather than silently returning nothing,
 * which would read as "no activity" and is the more dangerous failure for an audit view.
 */
export function filterAudits(
  entries: AuditEntry[],
  opts: { since?: string; limit?: number } = {},
): { audits: AuditEntry[]; sinceApplied: boolean } {
  let sinceApplied = false
  let out = entries
  if (opts.since) {
    const t = Date.parse(opts.since)
    if (Number.isFinite(t)) {
      sinceApplied = true
      out = out.filter((e) => Date.parse(e.ts) >= t)
    }
  }
  // A non-positive or unparseable limit falls back to the default rather than clamping to
  // one row. Same reasoning as `since` above: in an audit view, quietly returning almost
  // nothing reads as "barely any activity", and that is the dangerous way to be wrong.
  const asked = Math.floor(opts.limit as number)
  const limit = Number.isFinite(asked) && asked >= 1 ? Math.min(500, asked) : DEFAULT_AUDIT_LIMIT
  return { audits: [...out].reverse().slice(0, limit), sinceApplied }
}

/** Counts for a compact summary: how the policy actually behaved over the window. */
export function summarizeAudits(entries: AuditEntry[]): {
  total: number
  allow: number
  warn: number
  deny: number
  unverifiable: number
  blockedNotionalUsd: number
} {
  return {
    total: entries.length,
    allow: entries.filter((e) => e.verdict === 'ALLOW').length,
    warn: entries.filter((e) => e.verdict === 'WARN').length,
    deny: entries.filter((e) => e.verdict === 'DENY').length,
    unverifiable: entries.filter((e) => e.unverifiable).length,
    // The honest traction metric: USD the policy actually refused. Not a projection.
    blockedNotionalUsd: entries
      .filter((e) => e.verdict === 'DENY')
      .reduce((a, e) => a + e.intent.notionalUsd, 0),
  }
}
