import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useInView } from 'framer-motion'
import { AddressField } from '../site/AddressField'
import { nth } from '../site/Band'
import { Flood, type Answer as FloodAnswer } from '../site/Flood'
import { Gate, type GateState } from '../site/Gate'
import { Rail } from '../site/Rail'
import { DisplayHeading, Lede } from '../ui/display'
import { CHAIN_BY_ID, type ChainId } from '../../lib/chains'
import { readPayee, type AgentIdentity, type Reputation } from '../../lib/mcp-client'
import { adverseRecordOf, emptyReadMessage, NO_VERDICT_NOTE, NOT_REACHED_NOTE, previewVerdict, UNKNOWN_PAYEE_NOTE, type RecordRead } from '../../lib/trust-preview'

/**
 * The free check of /arc, at the gate.
 *
 * It is the same two reads and the same verdict line as everywhere else (lib/mcp-client,
 * lib/trust-preview); this file only says the answer. The first example runs by itself when the
 * gate comes into view, so a visitor sees the product work without typing, and sees the token
 * roll in while it does. The gate says the answer, its colour fills the floor, and the four
 * lines under the rail say why.
 */

type Answer = { query: string; identity: AgentIdentity | null; reputation: Reputation | null; read: RecordRead; unreachable: boolean }
type Line = { name: string; says: ReactNode }

const short = (a: string) => `${a.slice(0, 6)}...${a.slice(-4)}`

/** What the gate shows for an answer. "No history" is its own answer: new is not the same as bad. */
function gateFor(a: Answer): { state: GateState; words?: string } {
  if (a.unreachable || a.read === 'unreadable') return { state: 'error' }
  if (a.read === 'not-reached') return { state: 'error', words: 'Nothing found for that' }
  const verdict = verdictOf(a)
  if (verdict === 'DENY') return { state: 'stop' }
  if (a.read === 'no-record') return { state: 'unknown' }
  if (verdict === 'ALLOW') return { state: 'ok', words: 'Looks safe to pay' }
  if (verdict === 'WARN') return { state: 'careful' }
  return { state: 'unknown', words: 'No verdict from this' }
}

const isVerified = (a: Answer) => Boolean(a.identity) || a.reputation?.onchain === 'registered'

function verdictOf(a: Answer) {
  return previewVerdict({
    score: a.reputation?.score ?? 0,
    kya: a.reputation?.kya,
    verified: isVerified(a),
    sybil: a.reputation?.sybil?.level,
    read: a.read,
    adverseRecord: adverseRecordOf(a.reputation),
  })
}

function whoIsIt({ identity }: Answer, verified: boolean): ReactNode {
  if (identity) {
    const chain = CHAIN_BY_ID[identity.chain as ChainId]?.name ?? identity.chain ?? 'chain'
    if (identity.partial) return `This wallet holds an ERC-8004 identity token on ${chain}. The public RPC cannot list which one; search by agent number for the full record.`
    return (
      <>
        Token #{identity.tokenId} on {chain}, held by <span className="font-mono">{short(identity.owner)}</span>. Read live from the ERC-8004 registry.
        {identity.ambiguity && ` ${identity.ambiguity.note}`}
      </>
    )
  }
  if (verified) return 'Registered on our platform, with its identity anchored on chain.'
  return 'No ERC-8004 identity found, so we do not know who this is. That alone does not mean it is bad.'
}

function whoControlsIt({ reputation, read }: Answer, verified: boolean): string {
  if (reputation?.kya === 'verified') return "The operator proved they hold the agent's keys (KYA)."
  if (reputation?.kya === 'revoked') return 'The proof of control (KYA) was revoked. This agent is flagged as an incident.'
  if (read === 'unreadable') return 'Could not be read just now, so we do not know.'
  return verified ? 'Not proven yet. The identity exists, and nobody has shown us they control its wallet (KYA).' : 'Nothing to prove yet: there is no identity to attach it to (KYA).'
}

function howHasItBehaved({ reputation, read }: Answer): string {
  if (read === 'unreadable') return 'Could not be read just now, so we do not know whether we hold a record of it.'
  if (read !== 'record' || !reputation) return 'We hold no record of it, so there is no history to score. That says nothing bad about it.'
  const b = reputation.breakdown
  const parts = b ? `: settlement ${b.settlement}, validation ${b.validation}, tenure ${b.tenure}${typeof b.behavior === 'number' ? `, behavior ${b.behavior >= 0 ? '+' : ''}${b.behavior}` : ''}` : ''
  const sybil = reputation.sybil?.level
  return `${reputation.score} out of 1000, from real settlements on chain${parts}. Recent activity counts more than old activity.${sybil && sybil !== 'none' ? ` Signs of the same owner on both sides: ${sybil}.` : ''}`
}

/** The reasons behind the answer, each one a fact the reads carried. */
function why(a: Answer, verified: boolean): string {
  if (a.read === 'unreadable') return 'No answer: a preview cannot judge what it could not read. Try again in a few seconds, and do not pay on this.'
  const verdict = verdictOf(a)
  if (!verdict) return a.read === 'not-reached' ? NOT_REACHED_NOTE : NO_VERDICT_NOTE
  if (a.read === 'no-record' && !a.identity) return UNKNOWN_PAYEE_NOTE
  const { reputation: rep } = a
  const kya = rep?.kya
  const sybil = rep?.sybil?.level
  const score = rep?.score ?? 0
  const adverse = adverseRecordOf(rep)
  const contested = rep?.behavioral?.contestedJobs ?? 0
  const heldAgainstIt = kya === 'revoked' || sybil === 'high'
  const r: string[] = []
  if (kya === 'revoked') r.push('Its proof of control was revoked.')
  if (sybil === 'high') r.push('Its reputation is mostly self-dealt.')
  if (sybil === 'medium') r.push('Part of its activity is with the same operator.')
  if (a.read !== 'record') r.push('We do not know how it has behaved. That does not mean it is bad, and it does not mean it is clean.')
  else {
    if (!verified) r.push('No on-chain identity was found.')
    if (score < 200) {
      if (adverse) r.push(`Its score ${score} is below 200, and our record holds evidence against it.`)
      else if (adverse === false && !heldAgainstIt) r.push(`Our record ${contested > 0 ? 'holds no evidence against it' : 'holds nothing against it'}, and not enough to vouch for it: ${score} is below 200.`)
    } else if (score < 500) {
      r.push(`Its score ${score} is in the caution band, 200 to 500.`)
      if (adverse) r.push(`Our record holds evidence against it: rejected settlements or attempts to override a guardrail${score < 400 ? ', so a payment over $100 to it would be refused' : ''}.`)
    }
    if (kya === 'unverified' && verified) r.push('Control of its wallet is not proven yet.')
    if (contested > 0) r.push(`${contested} job${contested === 1 ? '' : 's'} refunded or disputed by a client. A contest costs the client nothing while we fund the escrow, so it lowers the score and is not counted as evidence.`)
  }
  return r.join(' ') || 'Known identity, proven control and a strong record.'
}

function linesFor(a: Answer): Line[] {
  const verified = isVerified(a)
  return [
    { name: 'Who is it?', says: whoIsIt(a, verified) },
    { name: 'Who controls it?', says: whoControlsIt(a, verified) },
    { name: 'How has it behaved?', says: howHasItBehaved(a) },
    { name: 'So what is the answer?', says: why(a, verified) },
  ]
}

/** What stands under the rail before there is an answer: the four things the check looks at. */
const WAITING: Line[] = [
  { name: 'Who is it?', says: 'We read its identity from the ERC-8004 registry.' },
  { name: 'Who controls it?', says: 'We look for proof that its operator holds the keys.' },
  { name: 'How has it behaved?', says: 'We score its past settlements, from 0 to 1000.' },
  { name: 'So what is the answer?', says: 'One of four answers, with the reason for it.' },
]

export default function ArcTry({ examples, footnote }: { examples: readonly { label: string; q: string }[]; footnote: string }) {
  const [query, setQuery] = useState(examples[0].q)
  const [loading, setLoading] = useState(false)
  const [answer, setAnswer] = useState<Answer | null>(null)
  const turn = useRef(0)
  const stage = useRef<HTMLDivElement>(null)
  const seen = useInView(stage, { once: true, amount: 0.35 })
  const first = examples[0].q

  const check = useCallback(async (raw: string) => {
    const q = raw.trim()
    if (!q) return
    const mine = ++turn.current
    setLoading(true)
    const r = await readPayee(q)
    // A newer question was asked while this one was out: its answer is the one to show.
    if (mine !== turn.current) return
    setAnswer({ query: q, ...r })
    setLoading(false)
  }, [])

  // Runs by itself once, when there is somebody to see it, unless they were faster.
  useEffect(() => {
    if (seen && turn.current === 0) void check(first)
  }, [seen, check, first])

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void check(query)
  }

  const nothing = answer && !loading ? (answer.unreachable ? 'The oracle could not be reached just now. Try again in a few seconds.' : emptyReadMessage(answer.read, !answer.identity && !answer.reputation)) : null
  const gate = loading ? { state: 'looking' as GateState } : answer ? gateFor(answer) : { state: 'idle' as GateState }
  const lines = answer && !loading && !nothing ? linesFor(answer) : WAITING

  const flood: FloodAnswer | null = gate.state === 'ok' || gate.state === 'careful' || gate.state === 'stop' ? gate.state : null

  return (
    <div>
      {/* As large as the floor this stands on: its frame is wider than us, its room is the band's. */}
      <span aria-hidden="true" className="absolute left-1/2 z-0 w-screen -translate-x-1/2 [inset-block:calc(var(--band)*-1)]">
        <Flood answer={flood} at={{ x: '80%', y: '52%' }} />
      </span>
      <div ref={stage} className="grid-12 relative z-[1] items-end">
        <div className="self-center lg:col-span-7 lg:pb-10">
          <DisplayHeading>Ask about an agent.</DisplayHeading>
          <Lede className="mb-8 mt-4">The first one is our own agent on Arc Mainnet. It is new, and we do not pretend to know more about it than that.</Lede>
          <AddressField
            id="arc-check-query"
            label="Agent number, full agent id or owner address"
            placeholder="Agent id or owner address"
            value={query}
            onChange={setQuery}
            onSubmit={onSubmit}
            busy={loading}
            hint={footnote}
            examples={examples.map((x) => ({ label: x.label, value: x.q }))}
            onExample={(v) => {
              setQuery(v)
              void check(v)
            }}
          />
        </div>
        {/* Its picture has air on both sides; the block itself ends on the frame's right edge. */}
        <Gate state={gate.state} words={gate.words} eager={false} className="gate-size mx-auto lg:col-span-5 lg:mr-[calc(-38*var(--u))] lg:justify-self-end" />
      </div>
      <Rail height={20} className="rail-bleed" />

      <div aria-live="polite" aria-busy={loading} className="relative z-[1] pt-12">
        {answer && !loading && (
          <p className="mb-6 text-small text-foreground/75">
            Answer for <span className="break-hash font-mono text-foreground">{answer.query}</span>, read just now.
          </p>
        )}
        {nothing ? (
          <p className="max-w-[60ch] text-sub">{nothing}</p>
        ) : (
          <dl className="grid gap-[var(--gap)] sm:grid-cols-2 lg:grid-cols-4">
            {lines.map((l, i) => (
              <div key={l.name} className="rise" style={nth(i)}>
                <dt className="text-sub font-semibold">{l.name}</dt>
                <dd className="mt-2 text-body text-foreground/80">{l.says}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  )
}
