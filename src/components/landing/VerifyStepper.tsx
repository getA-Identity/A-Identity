import { type ReactNode } from 'react'
import { Check, CircleAlert, X } from 'lucide-react'
import { CHAIN_BY_ID, type ChainId } from '../../lib/chains'
import type { AgentIdentity, Reputation } from '../../lib/mcp-client'
import { gaveUp } from '../../lib/own-wallets'
import { adverseRecordOf, hasPublicId, NO_LIST_NOTE, NO_VERDICT_NOTE, previewVerdict, UNKNOWN_PAYEE_NOTE, type ListRead, type RecordRead } from '../../lib/trust-preview'
import { cn } from '../../lib/utils'
import { named, networkWithMoney } from '../check/plain'
import { answerOf } from '../product/answer'

/**
 * The four live reads behind an answer, in the order a payer should ask them:
 *
 *   1. Is it on a public list of agents (ERC-8004)?
 *   2. Did it prove its wallet (KYA, Know Your Agent), or was that proof taken back?
 *   3. How has it behaved, as a score from 0 to 1000?
 *   4. What follows from that, with the reasons.
 *
 * They are shown together the moment they are here. An earlier version let them appear one by
 * one on a timer, which made a finished read look like work and kept the answer back for three
 * seconds.
 */

function verdictReasons(score: number, kya: string | undefined, verified: boolean | null, sybil: string | undefined, onPlatform: boolean, adverseRecord: boolean | null, contested: number, given: string | null): string[] {
  const r: string[] = []
  // Nothing else about it matters then, and "its proof stands" beside this would be false comfort.
  if (given) return [`it is held by an address we gave up on ${given}. That address is not ours any more. Do not pay it`]
  if (kya === 'revoked') r.push('its identity check was taken back, and it is flagged after an incident')
  if (!onPlatform) r.push('we hold no record of this agent, so we do not know how it has behaved. That does not mean it is bad, and it does not mean it is clean')
  if (verified === false) r.push('we found it on no public list of agents')
  if (verified === null) r.push('the public lists of agents gave no answer just now, so we do not know who holds it')
  if (sybil === 'high') r.push('most of its record comes from jobs its own owner ordered')
  if (sybil === 'medium') r.push('a part of its record comes from jobs its own owner ordered')
  // Revoked and Sybil high are held against it, so "holds nothing against it" would be false there.
  const heldAgainstIt = kya === 'revoked' || sybil === 'high'
  // With no record, a score only says we have no history for it, so it is no reason.
  if (onPlatform && score < 200) {
    if (adverseRecord === true) r.push(`its score of ${score} is under 200, and our record holds something against it`)
    else if (adverseRecord === false && !heldAgainstIt) r.push(`our record of it ${contested > 0 ? 'holds nothing proven against it' : 'holds nothing against it'}, and not enough to vouch for it: its score of ${score} is under 200`)
  }
  else if (onPlatform && score < 500) {
    r.push(`its score of ${score} is between 200 and 500, which is not enough for us to vouch for it`)
    if (adverseRecord === true) r.push(`our record holds something against it: payments its owner refused, or attempts to get around a limit${score < 400 ? ', so a payment over $100 to it would be refused' : ''}`)
  }
  if (kya === 'unverified' && verified) r.push('nobody has proved yet that they control its wallet')
  if (onPlatform && contested > 0) r.push(`${contested === 1 ? '1 job was' : `${contested} jobs were`} refunded or disputed by a customer. A dispute costs the customer nothing while we put up the money, so it lowers the score and is not counted as proof`)
  if (r.length === 0) r.push('it is registered, it proved that it controls its wallet, and its score is strong')
  return r
}

/**
 * How a read turned out. Three outcomes, not two: the last one can end in "be careful", and
 * drawing that with the same cross a refusal gets would say "refused" next to a caution.
 */
type Outcome = 'pass' | 'caution' | 'fail'

const OUTCOME: Record<Outcome, { cls: string; Icon: typeof Check; said: string }> = {
  pass: { cls: 'bg-ok/10 text-ok', Icon: Check, said: 'Good: ' },
  caution: { cls: 'bg-warn/12 text-warn', Icon: CircleAlert, said: 'Open: ' },
  fail: { cls: 'bg-danger/10 text-danger', Icon: X, said: 'Bad: ' },
}

function Read({ outcome, title, standard, children }: { outcome: Outcome; title: string; standard?: string; children: ReactNode }) {
  const { cls, Icon, said } = OUTCOME[outcome]
  return (
    <li className="rise grid grid-cols-[40px_minmax(0,1fr)] gap-x-4 border-b border-border py-5">
      <span aria-hidden="true" className={cn('grid h-10 w-10 place-items-center rounded-full', cls)}>
        <Icon size={19} strokeWidth={2.4} />
      </span>
      <div className="min-w-0 pt-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h4 className="text-sub font-semibold">
            <span className="sr-only">{said}</span>
            {title}
          </h4>
          {standard && <span className="text-small text-foreground/75">{standard}</span>}
        </div>
        <div className="mt-1.5 text-body text-foreground/80">{children}</div>
      </div>
    </li>
  )
}

const strong = 'font-semibold text-foreground'

export default function VerifyStepper({ identity, list, reputation, recordRead, query, className }: {
  identity: AgentIdentity | null
  /** How the look at the public lists went; see lib/trust-preview.ts. */
  list: ListRead
  reputation: Reputation | null
  /** What the reputation read found; see lib/trust-preview.ts. */
  recordRead: RecordRead
  /** What was looked up; it names the list for a screen reader. */
  query: string
  className?: string
}) {
  const verified = hasPublicId(list, reputation?.onchain)
  const given = gaveUp(identity?.owner)?.retiredOn ?? null
  const kya = reputation?.kya
  const score = reputation?.score ?? 0
  const sybil = reputation?.sybil?.level
  const onPlatform = recordRead === 'record'
  const unreadable = recordRead === 'unreadable'
  const adverseRecord = adverseRecordOf(reputation)
  const verdict = previewVerdict({ score, kya, verified, sybil, read: recordRead, adverseRecord, gaveUp: given !== null })
  const reasons = verdictReasons(score, kya, verified, sybil, onPlatform, adverseRecord, reputation?.behavioral?.contestedJobs ?? 0, given)
  const bd = reputation?.breakdown
  // Name the network the read actually happened on. An earlier version knew two chains and
  // nothing else, so an identity resolved on Celo or Robinhood was reported as Arc.
  const chain = identity?.chain ? CHAIN_BY_ID[identity.chain as ChainId] : undefined
  const where = chain ? named(networkWithMoney(chain)) : (identity?.chain ?? 'its network')

  return (
    <ol aria-label={`Four live reads about ${query}`} className={cn('border-t border-border', className)}>
      <Read outcome={verified ? 'pass' : 'caution'} title="Is it registered?">
        {verified && identity?.partial ? (
          <>Yes. This wallet <b className={strong}>holds a registered agent</b> ({where}). We could not read its number, so search by the agent&apos;s number for the full record.</>
        ) : verified && identity ? (
          <>Yes. It is number <b className={cn('font-mono text-small', strong)}>#{identity.tokenId}</b> on the public list ({where}), held by <b className={cn('font-mono text-small', strong)}>{identity.owner.slice(0, 6)}...{identity.owner.slice(-4)}</b>.</>
        ) : verified ? (
          <>Yes. It is registered with us, and its public ID was confirmed.</>
        ) : verified === null ? (
          <>The public lists gave no answer just now, so we do not know. Try again in a few seconds.</>
        ) : (
          <>We found it on no public list of agents, so we do not know who it is. That alone does not mean it is bad.</>
        )}
      </Read>

      <Read outcome={given || kya === 'revoked' ? 'fail' : kya === 'verified' ? 'pass' : 'caution'} title="Did it prove its wallet?">
        {given && <>That no longer counts. We gave up the wallet that holds it on {given}, and it is not ours any more.</>}
        {!given && kya === 'verified' && <>Yes. Whoever runs it proved that they control its wallet, and the proof is written in public.</>}
        {!given && kya === 'revoked' && <>The proof was <b className="font-semibold text-danger">taken back</b>. This agent is flagged after an incident.</>}
        {!given && unreadable && <>Could not be read just now, so we do not know.</>}
        {!given && !unreadable && (kya === 'unverified' || !kya) && (verified !== false ? <>Not yet. Nobody has proved that they control its wallet.</> : <>No, and without a registered agent there is nothing to prove it for.</>)}
      </Read>

      {/* Good from 500 on, which is where the answer below stops calling it a reason to be careful. */}
      <Read outcome={!onPlatform ? 'caution' : score >= 500 ? 'pass' : score < 200 && adverseRecord === true ? 'fail' : 'caution'} title="How has it behaved?" standard="0 to 1000">
        {unreadable ? (
          <>This failed just now, so we do not know whether we hold a record of this agent.</>
        ) : !onPlatform ? (
          <>We hold no record of how it behaved, so there is no history to score. That says nothing bad about it.</>
        ) : (
          <>
            <b className={strong}>{score}</b> of 1000, from its real record
            {bd && <> (payments {bd.settlement}, clean record {bd.validation}, time active {bd.tenure}{typeof bd.behavior === 'number' ? `, job outcomes ${bd.behavior >= 0 ? '+' : ''}${bd.behavior}` : ''})</>}
            {sybil && sybil !== 'none' && <>. Signs that it paid itself: <b className={strong}>{sybil}</b></>}
            . Recent activity counts more than old.
          </>
        )}
      </Read>

      <Read outcome={!verdict ? 'caution' : verdict === 'ALLOW' ? 'pass' : verdict === 'WARN' ? 'caution' : 'fail'} title="So, pay it?" standard={verdict ? undefined : 'No answer'}>
        {unreadable && !given ? (
          <>No answer: we cannot judge what we could not read. Try again in a few seconds, and do not pay on this.</>
        ) : !verdict ? (
          <>{verified === null ? NO_LIST_NOTE : NO_VERDICT_NOTE}</>
        ) : (
          <>
            <p><b className={cn('font-semibold', answerOf(verdict, recordRead).tone)}>{answerOf(verdict, recordRead).words}.</b></p>
            <ul className="mt-1 space-y-1">
              {reasons.map((r) => (
                <li key={r}>{r.charAt(0).toUpperCase() + r.slice(1)}.</li>
              ))}
            </ul>
            {recordRead === 'no-record' && !identity && <p className="mt-2">{UNKNOWN_PAYEE_NOTE}</p>}
          </>
        )}
      </Read>
    </ol>
  )
}
