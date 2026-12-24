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
import { gaveUp } from '../../lib/own-wallets'
import { adverseRecordOf, emptyReadMessage, hasPublicId, NO_LIST_NOTE, NO_VERDICT_NOTE, NOT_REACHED_NOTE, previewVerdict, UNKNOWN_PAYEE_NOTE, type ListRead, type RecordRead } from '../../lib/trust-preview'

/**
 * The free check of /arc, at the gate.
 *
 * It is the same two reads and the same verdict line as everywhere else (lib/mcp-client,
 * lib/trust-preview); this file only says the answer. The first example runs by itself when the
 * gate comes into view, so a visitor sees the product work without typing, and sees the token
 * roll in while it does. The gate says the answer, its colour fills the floor, and the four
 * lines under the rail say why.
 */

type Answer = { /** What was asked, in the words the page shows for it. */ query: string; /** The name of the example that was pressed, or null for a question somebody typed. */ example: string | null; identity: AgentIdentity | null; list: ListRead; reputation: Reputation | null; read: RecordRead; unreachable: boolean }
type Line = { name: string; says: ReactNode }

const short = (a: string) => `${a.slice(0, 6)}...${a.slice(-4)}`

/** What the gate shows for an answer. "No history" is its own answer: new is not the same as bad. */
function gateFor(a: Answer): { state: GateState; words?: string } {
  if (givenUp(a)) return { state: 'stop' }
  if (a.unreachable || a.read === 'unreadable') return { state: 'error', words: 'Could not check' }
  if (a.read === 'not-reached') return { state: 'error', words: 'Could not check' }
  const verdict = verdictOf(a)
  if (verdict === 'DENY') return { state: 'stop' }
  if (a.read === 'no-record') return { state: 'unknown' }
  if (verdict === 'ALLOW') return { state: 'ok' }
  if (verdict === 'WARN') return { state: 'careful' }
  return { state: 'unknown', words: 'Could not check' }
}

const isVerified = (a: Answer) => hasPublicId(a.list, a.reputation?.onchain)
/** The day we gave up the address that holds it, or null. */
const givenUp = (a: Answer) => gaveUp(a.identity?.owner)?.retiredOn ?? null

function verdictOf(a: Answer) {
  return previewVerdict({
    score: a.reputation?.score ?? 0,
    kya: a.reputation?.kya,
    verified: isVerified(a),
    sybil: a.reputation?.sybil?.level,
    read: a.read,
    adverseRecord: adverseRecordOf(a.reputation),
    gaveUp: givenUp(a) !== null,
  })
}

/** A network by its everyday name. One where nothing is worth money says so. */
function networkSaid(name: string): string {
  const base = name.replace(/^circle\s+/i, '').replace(/\s*\(?(mainnet|testnet|sepolia)\)?$/i, '')
  return /testnet|sepolia/i.test(name) ? `${base} (test money)` : base
}

function whoIsIt({ identity, example }: Answer, verified: boolean | null): ReactNode {
  if (identity) {
    const where = networkSaid(CHAIN_BY_ID[identity.chain as ChainId]?.name ?? identity.chain ?? 'a network we could not name')
    if (identity.partial) return `This wallet holds a public agent ID on ${where}. We cannot see which one from here. Search by agent number for the full record.`
    return (
      <>
        Agent #{identity.tokenId} on {where}, held by <span className="font-mono">{short(identity.owner)}</span>. Read live from the public list of agents.
        {/* One of our own examples names its agent on the button, so there is nothing to be certain about. */}
        {identity.ambiguity && !example && ` The same number is in use on ${identity.ambiguity.matches.length} networks, so it does not name one agent. Use the full agent ID to be certain.`}
      </>
    )
  }
  if (verified) return 'Registered with us, and its ID is written in public.'
  if (verified === null) return 'The public lists gave no answer just now, so we do not know. Try again in a few seconds.'
  return 'No public ID found, so we do not know who this is. That alone does not mean it is bad.'
}

function whoControlsIt(a: Answer, verified: boolean | null): string {
  const { reputation, read } = a
  const given = givenUp(a)
  if (given) return `Not the people who proved it. We gave up the wallet that holds it on ${given}, and it is not ours any more.`
  if (reputation?.kya === 'verified') return 'The people behind it proved that they control its wallet.'
  if (reputation?.kya === 'revoked') return 'The proof of control was taken back. We mark this agent as a problem case.'
  if (read === 'unreadable') return 'Could not be read just now, so we do not know.'
  return verified === false ? 'Nothing to prove yet: there is no public ID to attach it to.' : 'Not proven yet. Nobody has shown us that they control its wallet.'
}

function howHasItBehaved({ reputation, read }: Answer): string {
  if (read === 'unreadable') return 'Could not be read just now, so we do not know whether we hold a record of it.'
  if (read !== 'record' || !reputation) return 'We hold no record of how it behaved, so there is no history to score. That says nothing bad about it.'
  const b = reputation.breakdown
  const parts = b ? `: ${b.settlement} for payments, ${b.validation} for payments without a refusal, ${b.tenure} for time with us${typeof b.behavior === 'number' ? ` and ${b.behavior} for jobs` : ''}` : ''
  const sybil = reputation.sybil?.level
  return `${reputation.score} out of 1000, from payments on the public record${parts}. Recent activity counts more than old activity.${sybil && sybil !== 'none' ? ` Signs of the same person on both sides: ${sybil}.` : ''}`
}

/** The reasons behind the answer, each one a fact the reads carried. */
function why(a: Answer, verified: boolean | null): string {
  const given = givenUp(a)
  if (given) return `Don't pay. It is held by an address we gave up on ${given}. That address is not ours any more.`
  if (a.read === 'unreadable') return 'Could not check: we cannot judge what we could not read. Try again in a few seconds, and do not pay on this.'
  const verdict = verdictOf(a)
  if (!verdict) return a.read === 'not-reached' ? NOT_REACHED_NOTE : verified === null ? NO_LIST_NOTE : NO_VERDICT_NOTE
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
  if (sybil === 'high') r.push('Its score comes mostly from trading with itself.')
  if (sybil === 'medium') r.push('In part of its activity the same person is on both sides.')
  if (a.read !== 'record') r.push('We do not know how it has behaved. That does not mean it is bad, and it does not mean it is clean.')
  else {
    if (verified === false) r.push('No public ID was found.')
    if (verified === null) r.push('The public lists of agents gave no answer just now.')
    if (score < 200) {
      if (adverse) r.push(`Its score ${score} is below 200, and our record holds evidence against it.`)
      else if (adverse === false && !heldAgainstIt) r.push(`Our record ${contested > 0 ? 'holds no evidence against it' : 'holds nothing against it'}, and not enough to vouch for it: ${score} is below 200.`)
    } else if (score < 500) {
      r.push(`Its score ${score} is between 200 and 500, where our answer is to be careful.`)
      if (adverse) r.push(`Our record holds evidence against it: payments that were turned down, or attempts to get around a limit${score < 400 ? ". For a payment over $100 the answer would be: don't pay" : ''}.`)
    }
    if (kya === 'unverified' && verified) r.push('Control of its wallet is not proven yet.')
    if (contested > 0) r.push(`${contested} job${contested === 1 ? '' : 's'} refunded or disputed by a buyer. That costs the buyer nothing while the money held for a job is ours, so it lowers the score and does not count as evidence.`)
  }
  return r.join(' ') || 'We know who it is, it proved control of its wallet, and it has a strong record.'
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
  { name: 'Who is it?', says: 'We look it up in the public list of agents.' },
  { name: 'Who controls it?', says: 'We look for proof that the people behind it control its wallet.' },
  { name: 'How has it behaved?', says: 'We score its past payments, from 0 to 1000.' },
  { name: 'So what is the answer?', says: "OK to pay, be careful or don't pay, with the reason. If we know too little, we say so." },
]

export default function ArcTry({ examples, footnote }: { examples: readonly { label: string; q: string }[]; footnote: string }) {
  // An example stands in the field by its name; the full ID behind it is only for our server.
  const [query, setQuery] = useState(examples[0].label)
  const [loading, setLoading] = useState(false)
  const [answer, setAnswer] = useState<Answer | null>(null)
  const turn = useRef(0)
  const stage = useRef<HTMLDivElement>(null)
  const seen = useInView(stage, { once: true, amount: 0.35 })
  const first = examples[0].label

  const check = useCallback(async (raw: string) => {
    const typed = raw.trim()
    const example = examples.find((x) => x.label === typed)
    const q = example?.q ?? typed
    if (!q) return
    const mine = ++turn.current
    setLoading(true)
    const r = await readPayee(q)
    // A newer question was asked while this one was out: its answer is the one to show.
    if (mine !== turn.current) return
    setAnswer({ query: typed, example: example?.label ?? null, ...r })
    setLoading(false)
  }, [examples])

  // Runs by itself once, when there is somebody to see it, unless they were faster.
  useEffect(() => {
    if (seen && turn.current === 0) void check(first)
  }, [seen, check, first])

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void check(query)
  }

  const empty = answer && !loading ? emptyReadMessage(answer.read, !answer.identity && !answer.reputation) : null
  const nothing = answer && !loading && answer.unreachable ? 'Our checker could not be reached just now. Try again in a few seconds.' : empty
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
          <DisplayHeading>Try it on an agent.</DisplayHeading>
          <Lede className="mb-8 mt-4">The first one is our own agent on Arc. It is new, and we do not pretend to know more about it than that.</Lede>
          <AddressField
            id="arc-check-query"
            label="Agent number, full agent ID or wallet address"
            placeholder="#0 or 0x..."
            value={query}
            onChange={setQuery}
            onSubmit={onSubmit}
            busy={loading}
            hint={footnote}
            examples={examples.map((x) => ({ label: x.label, value: x.label }))}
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
            Answer for <span className={answer.example ? 'font-medium text-foreground' : 'break-hash font-mono text-foreground'}>{answer.query}</span>, read just now.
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
