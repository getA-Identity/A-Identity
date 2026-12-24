/**
 * What a free reputation read says about the platform record behind a preview verdict.
 *
 * The site reads the get_reputation MCP tool, and a found:true there is not a platform record: an
 * identity with no record answers with an identity-only score (mcp/src/server.ts). Four answers,
 * because they mean four different things to the person reading the page:
 *
 *   - record: we hold a record that speaks for this query.
 *   - no-record: we looked and hold none, so we do not know how it has behaved.
 *   - unreadable: the read failed. Nothing was learned, and it must not read as no-record: for a
 *     revoked agent, "no record" would be a false and reassuring thing to show.
 *   - not-reached: the read worked and this id reached no record and no identity, so nothing was
 *     looked up (lookedUp false). A made-up id, or a token whose chain read failed. The same reason
 *     it must not read as no-record.
 *
 * An address speaks only for a record that proved control of it, the same reading risk_check gives
 * it: reputationForQuery in mcp/src/platform/agents.ts answers an address that way, so a registration
 * that merely names a wallet comes back as no answer, revoked or not. Pure and import-free: the
 * backend suite runs it.
 */
export type RecordRead = 'record' | 'no-record' | 'unreadable' | 'not-reached'

type RepAnswer<T> = { ok: true; data: { found: boolean; reputation?: T; lookedUp?: boolean } } | { ok: false; error: string }

export function readRecord<T extends { basis?: string }>(res: RepAnswer<T>): { read: RecordRead; reputation: T | null } {
  if (!res.ok) return { read: 'unreadable', reputation: null }
  if (!res.data.found && res.data.lookedUp === false) return { read: 'not-reached', reputation: null }
  const rep = res.data.found ? (res.data.reputation ?? null) : null
  if (!rep || rep.basis?.startsWith('onchain-identity')) return { read: 'no-record', reputation: null }
  return { read: 'record', reputation: rep }
}

/** What the reputation answer says the record holds against the agent, where it says it. */
export type AdverseEcho = {
  discipline?: { rejectedSettlements?: unknown; overrideAttempts?: unknown } | null
}

/**
 * The evidence asp/risk.ts counts, read from what the answer really carries: rejected settlements and
 * guardrail override attempts. A contested job is not in it: it costs the client nothing while we fund
 * the escrow, so it lowers the score and is named, and risk.ts says why. Null when the answer does not
 * carry both and neither is already positive, because nothing seen is not nothing held.
 */
export function adverseRecordOf(rep: AdverseEcho | null | undefined): boolean | null {
  const inputs = [rep?.discipline?.rejectedSettlements, rep?.discipline?.overrideAttempts]
  if (inputs.some((n) => typeof n === 'number' && n > 0)) return true
  return inputs.every((n) => typeof n === 'number') ? false : null
}

export type PreviewVerdict = 'ALLOW' | 'WARN' | 'DENY'

/**
 * How the look at the public lists of agents went. "unreadable" is not "none": a list that gave no
 * answer says nothing about the agent, so no page may say that it is on none.
 */
export type ListRead = 'found' | 'none' | 'unreadable'

/** Whether it has a public ID, as far as the reads can tell. Null: no list answered, so we do not know. */
export function hasPublicId(list: ListRead, onchain?: string): boolean | null {
  if (list === 'found' || onchain === 'registered') return true
  return list === 'none' ? false : null
}

/**
 * asp/risk.ts's line, for a preview at no particular amount. DENY means we hold evidence against the
 * agent, so a low score alone is not one. Null means no verdict, and it means one of three things: the
 * read failed, the id reached nothing, or the score is low and the read does not show what the record holds. A preview does
 * not invent a verdict from what it cannot see: this page previews, and the paid verdict is the one
 * anybody acts on.
 *
 * Two things the pages know besides the scorer's own signals. An agent held by an address we gave up
 * is a DENY here, because the free check says the same about that address. And when no public list
 * answered (verified null), only a verdict that holds either way is given.
 */
export function previewVerdict(s: {
  score: number
  kya?: string
  verified: boolean | null
  sybil?: string
  read: RecordRead
  adverseRecord: boolean | null
  gaveUp?: boolean
}): PreviewVerdict | null {
  if (s.gaveUp) return 'DENY'
  if (s.read === 'unreadable' || s.read === 'not-reached') return null
  if (s.verified === null) {
    const listed = previewVerdict({ ...s, verified: true })
    return listed === previewVerdict({ ...s, verified: false }) ? listed : null
  }
  if (s.kya === 'revoked' || s.sybil === 'high') return 'DENY'
  if (s.read === 'no-record') return 'WARN'
  if (s.score < 200) return s.adverseRecord === null ? null : s.adverseRecord ? 'DENY' : 'WARN'
  if (!s.verified || s.kya !== 'verified' || s.score < 500 || s.sybil === 'medium') return 'WARN'
  return 'ALLOW'
}

/**
 * The same line for a roster row, which carries a score and a KYA status and nothing about what the
 * record holds or its Sybil flag. Under 200 it cannot tell WARN from DENY, so it says neither.
 */
export function rosterVerdict(score: number, kya?: string): PreviewVerdict | null {
  if (kya === 'revoked') return 'DENY'
  if (score < 200) return null
  return score < 500 ? 'WARN' : 'ALLOW'
}

/** What the page says when it gives no verdict and the read did not fail. */
export const NO_VERDICT_NOTE = 'This free look does not show what our record holds against this agent, so this page gives no answer on its low score. The paid check does. Do not pay on this.'

/** What the page says when no public list answered and the verdict hangs on it. */
export const NO_LIST_NOTE = 'The public lists of agents gave no answer just now, and the answer depends on them. Try again in a few seconds, and do not pay on this.'

/** What the page says when the read worked and the id reached no record and no identity. */
export const NOT_REACHED_NOTE = 'That did not lead to a record we could read, so this page cannot tell you anything about it. Try the address of the receiver, which starts with 0x, or an agent number. Do not pay on this.'

/** What the page says about an address we looked up and hold nothing on, which is an answer and not an error. */
export const UNKNOWN_PAYEE_NOTE = 'We do not know this receiver yet. That does not mean it is bad, and it does not mean it is clean. Run the paid check before paying. If this is your wallet, register it and prove control of it.'

/** The error line for a read with nothing to show, or null when there is an answer to show. */
export function emptyReadMessage(read: RecordRead, nothingShown: boolean): string | null {
  if (!nothingShown) return null
  if (read === 'unreadable') return 'We tried to read its record and that failed just now, so we can say nothing about this agent. Try again in a few seconds.'
  if (read === 'not-reached') return NOT_REACHED_NOTE
  return null
}
