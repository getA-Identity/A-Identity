import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import AgentAvatar from '../components/AgentAvatar'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import TractionPanel from '../components/landing/TractionPanel'
import VerifyStepper from '../components/landing/VerifyStepper'
import { type OwlVerdict } from '../components/brand/OwlMark'
import { AnswerFloor, AnswerRegion, Reading } from '../components/check/AnswerPanel'
import CheckStage from '../components/check/CheckStage'
import Reach from '../components/check/Reach'
import { named, networkWithMoney } from '../components/check/plain'
import { tokenIsIn, useAnswerFocus } from '../components/check/gateMotion'
import { answerOf } from '../components/product/answer'
import { ScoreRail } from '../components/product/ScoreRail'
import { AddressField } from '../components/site/AddressField'
import { Band, BandHead, Split, nth } from '../components/site/Band'
import { CopyButton } from '../components/site/CopyButton'
import { Fold, Folds } from '../components/site/Fold'
import { Notice } from '../components/site/Notice'
import { RollingNumber } from '../components/site/RollingNumber'
import { Tag } from '../components/site/Tag'
import { APP_NAME } from '../lib/brand'
import { CHAINS, CHAIN_BY_ID, type ChainId } from '../lib/chains'
import { usePageMeta } from '../lib/head'
import { short } from '../lib/format'
import { gradeOf } from '../lib/reputation-bands'
import { readPayee, getRanking, holderOf, type AgentIdentity, type Reputation, type RankedAgent } from '../lib/mcp-client'
import { gaveUp, isOurWallet } from '../lib/own-wallets'
import { adverseRecordOf, emptyReadMessage, hasPublicId, NO_LIST_NOTE, NO_VERDICT_NOTE, previewVerdict, rosterVerdict, type ListRead, type RecordRead } from '../lib/trust-preview'
import { useAwake } from '../lib/useAwake'
import { cn } from '../lib/utils'
import { track } from '../lib/analytics'

/**
 * /explorer: look up any agent.
 *
 * It is the same room as the check pages. The gate on the stage is the answer: it looks while the
 * two reads run and then says what they came to. Under it stand the reasons, four live reads, and
 * then the score, as a length of rail. A lookup starts by itself with the agent in ?q=, or with
 * one of ours, and says that it is an example, so the page is never an empty form. Below are the
 * agents with a payment behind them, by score, and the guardrail's own numbers.
 */

/** The agent the page opens with: Meridian on Arc testnet, one of our own. */
const EXAMPLE = '849980'

/** How many chains a lookup actually dials, counted from the generated registry rather
 *  than written down: the copy said "on Circle Arc" while five more chains were live. */
const IDENTITY_CHAIN_COUNT = CHAINS.filter((c) => c.identityLive).length

const link = 'font-medium text-accent underline underline-offset-4 hover:no-underline'

const markOf = (v: string | null): OwlVerdict => (v ? (v.toLowerCase() as OwlVerdict) : 'neutral')

/** What the field shows for a question. The full ID of an agent is a code, so its number stands there. */
const plainOf = (q: string) => /^eip155:\d+:8004\/(\d+)$/.exec(q)?.[1] ?? q

/** What was asked: the question as our server needs it, and the words the page shows for it. */
type Asked = { q: string; shown: string }

/**
 * The score's on-chain anchor, as get_reputation returns it. A standing one links its feedback tx. One
 * the validator that wrote it has revoked (`revoked`, mcp/src/asp/attestations.ts) is history: it links
 * the revocation with its date and the feedback with the day it was written, and never offers itself as
 * an anchor of the score above, which is computed live either way. The backend's caveat stands in the
 * part for developers.
 */
function AnchorLine({ attestation: a }: { attestation: NonNullable<Reputation['onchainAttestation']> }) {
  if (a.revoked) {
    const writtenOn = /^\d{4}-\d{2}-\d{2}/.exec(a.attestedAt)?.[0]
    return (
      <p>
        We once{' '}
        <a href={a.txUrl} target="_blank" rel="noopener noreferrer" className={link}>
          wrote a score of this agent in public{writtenOn ? ` on ${writtenOn}` : ''}
        </a>{' '}
        and{' '}
        <a href={a.revoked.txUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-warn underline underline-offset-4 hover:no-underline">
          took it back on {a.revoked.revokedOn}
        </a>
        . So no public copy stands behind the score above.
      </p>
    )
  }
  return (
    <p>
      <a href={a.txUrl} target="_blank" rel="noopener noreferrer" className={link}>
        This score is also written in public
      </a>
      . Look at it there, not just here.
    </p>
  )
}

/** What the score is made of, for the reader who wants the parts. */
function ScoreParts({ reputation: r }: { reputation: Reputation }) {
  const bd = r.breakdown
  const beh = r.behavioral
  const rows: (readonly [string, ReactNode] | null | undefined | false)[] = [
    bd && (['Payments', `${bd.settlement} of 600`] as const),
    bd && (['Clean record', `${bd.validation} of 240`] as const),
    bd && (['Time active', `${bd.tenure} of 160`] as const),
    bd && typeof bd.behavior === 'number' && (['Job outcomes', bd.behavior >= 0 ? `+${bd.behavior}` : String(bd.behavior)] as const),
    beh && (['Finished jobs', beh.completedJobs] as const),
    beh && (['Disputed or refunded jobs', beh.contestedJobs] as const),
    beh && (['Share of disputes', `${Math.round(beh.disputeRate * 100)}%`] as const),
    beh && (['Average rating', beh.avgRating != null ? `${beh.avgRating.toFixed(1)} of 5` : 'not rated yet'] as const),
    typeof r.settledOnchain === 'number' && (['Payments that arrived', `${r.settledOnchain}${r.settledUsd ? `, $${r.settledUsd}` : ''}`] as const),
  ]
  return (
    <dl className="grid gap-x-10 sm:grid-cols-2">
      {rows.map(
        (row) =>
          row && (
            <div key={row[0]} className="flex items-baseline justify-between gap-4 border-b border-border py-3">
              <dt>{row[0]}</dt>
              <dd className="font-semibold tabular-nums text-foreground">{row[1]}</dd>
            </div>
          ),
      )}
    </dl>
  )
}

/** Who it is: under the verdict, on the left. */
function Who({ identity, reputation, verdict, query, example }: { identity: AgentIdentity | null; reputation: Reputation | null; verdict: string | null; query: string; /** The page chose this one, not the visitor. */ example: boolean }) {
  const owner = identity?.owner
  // The chain the identity was actually READ on decides the label, the fallback name and
  // the explorer link. This used to be a two-way ternary that sent almost every agent
  // to Arcscan and called it "Arc testnet", so a Celo or Robinhood agent got the wrong name
  // and a dead link. An unknown slug shows itself and links nowhere rather than claiming a chain.
  const chain = identity?.chain ? CHAIN_BY_ID[identity.chain as ChainId] : undefined
  const chainLabel = chain ? networkWithMoney(chain) : identity?.chain
  const ownerUrl = owner && /^0x[0-9a-fA-F]{40}$/.test(owner) && chain?.explorer ? `${chain.explorer}/address/${owner}` : null
  const given = gaveUp(owner)
  const ours = isOurWallet(owner) || isOurWallet(reputation?.provenWallet)
  const name =
    reputation?.name ||
    (identity && !identity.partial ? `Agent #${identity.tokenId}` : identity?.partial ? 'Registered agent' : query)
  const sybil = reputation?.sybil

  return (
    <div className="mt-6 border-t border-border pt-6">
      <div className="flex items-start gap-4">
        <AgentAvatar seed={owner || identity?.tokenId?.toString() || query} name={reputation?.name ?? undefined} size={64} verdict={markOf(verdict)} />
        <div className="min-w-0">
          <h3 className="break-hash text-title font-semibold">{name}</h3>
          <p className="mt-1 text-small text-foreground/80">
            {named([identity && !identity.partial ? `Agent ${identity.tokenId}` : null, chainLabel].filter(Boolean).join(', ') || 'On no public list of agents')}
          </p>
        </div>
      </div>

      {(example || ours || given || reputation?.kya === 'revoked' || reputation?.kya === 'verified' || sybil?.level === 'high' || sybil?.level === 'medium') && (
        <div className="mt-4 flex flex-wrap gap-2">
          {(example || ours) && <Tag tone="accent">{example ? 'An example: our own agent' : 'Our own agent'}</Tag>}
          {given && <Tag tone="stop">Held by a wallet we gave up</Tag>}
          {!given && reputation?.kya === 'revoked' && <Tag tone="stop">Wallet proof taken back</Tag>}
          {!given && reputation?.kya === 'verified' && <Tag>Wallet proven</Tag>}
          {(sybil?.level === 'high' || sybil?.level === 'medium') && (
            <Tag tone={sybil.level === 'high' ? 'stop' : 'careful'}>
              May have paid itself: {sybil.selfDealt} of {sybil.jobs} jobs
            </Tag>
          )}
        </div>
      )}

      {owner && (
        <div className="mt-3 flex flex-wrap items-center gap-x-2 text-small">
          <span className="text-foreground/80">Owner</span>
          {ownerUrl ? (
            <a href={ownerUrl} target="_blank" rel="noopener noreferrer" className={cn('inline-flex min-h-11 items-center gap-1.5 font-mono', link)}>
              {short(owner, 6)} <ArrowUpRight size={14} aria-hidden="true" />
              <span className="sr-only">, in the public record</span>
            </a>
          ) : (
            <span className="font-mono">{short(owner, 6)}</span>
          )}
          <CopyButton value={owner} what="the owner's address" />
        </div>
      )}
      {identity?.partial && <p className="mt-2 text-small text-foreground/80">This wallet holds a registered agent. Search by its number for the full record.</p>}
    </div>
  )
}

/** The score on a floor of its own: a record, so it stands on ink. */
function ScoreFloor({ reputation, verdict, recordRead, list }: { reputation: Reputation | null; verdict: string | null; recordRead: RecordRead; list: ListRead }) {
  const score = reputation?.score ?? 0
  return (
    <Band tone="ink">
      <Split
        title={reputation ? 'How it has behaved.' : 'No score.'}
        lede={
          reputation
            ? 'A score from 0 to 1000. The coin stands where this agent is now.'
            : undefined
        }
      >
        {reputation ? (
          <>
            <p className="flex flex-wrap items-baseline gap-x-4">
              <span className="text-figure font-semibold tabular-nums">
                <RollingNumber key={score} value={score} />
              </span>
              <span className="text-lead text-foreground/80">
                of 1000, {gradeOf(score).label.toLowerCase()}
              </span>
            </p>
            <ScoreRail score={score} size="lg" className="mt-8" />
            {!verdict && <p className="mt-8 max-w-[68ch] text-body text-foreground/80">{list === 'unreadable' ? NO_LIST_NOTE : NO_VERDICT_NOTE}</p>}
            {reputation.onchainAttestation && (
              <div className="mt-8 max-w-[68ch] text-body text-foreground/80">
                <AnchorLine attestation={reputation.onchainAttestation} />
              </div>
            )}
            <Folds className="mt-10">
              <Fold title="What the score is made of">
                <ScoreParts reputation={reputation} />
                <p className="mt-6">
                  The same record always gives the same score, and{' '}
                  <a href="https://a-identity-asp.onrender.com/methodology" target="_blank" rel="noopener noreferrer" className={link}>
                    you can work it out yourself
                  </a>
                  .
                </p>
              </Fold>
            </Folds>
          </>
        ) : (
          <p className="max-w-[62ch] text-lead text-foreground/85">
            {recordRead === 'unreadable'
              ? 'We could not read its record just now, so this page gives no answer. Try again in a few seconds, and do not pay on this.'
              : 'We hold no record of it, so we do not know how it has behaved. That does not mean it is bad, and it does not mean it is clean.'}
          </p>
        )}
      </Split>
    </Band>
  )
}

function BoardRow({ a, holder, place, active, onPick }: { a: RankedAgent; /** The wallet behind it, once it has been read. */ holder?: string | null; place: number; active: boolean; onPick: (a: RankedAgent) => void }) {
  const s = a.reputation?.score ?? 0
  // The same answer as after the press: an agent held by an address we gave up is a no.
  const v = gaveUp(holder) ? 'DENY' : rosterVerdict(s, a.kya)
  // Under 200 the score alone cannot tell careful from stop, so the list gives no answer there:
  // pressing the row runs the full read.
  const answer = v ? answerOf(v, 'record') : null
  return (
    <li className="rise border-b border-border" style={nth(place - 1)}>
      <button
        type="button"
        onClick={() => onPick(a)}
        aria-current={active ? 'true' : undefined}
        className={cn(
          'group -mx-3 grid min-h-[84px] w-[calc(100%+24px)] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-3 rounded-card px-3 py-4 text-left transition-colors duration-200 hover:bg-row focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:mx-0 sm:w-full sm:px-4 lg:grid-cols-[28px_minmax(0,304px)_minmax(0,1fr)_64px_150px] lg:py-0',
          active && 'bg-row',
        )}
      >
        <span className="hidden text-small tabular-nums text-foreground/75 lg:block">{place}</span>
        <span className="flex min-w-0 items-center gap-3.5">
          <AgentAvatar seed={a.onchainAgentId || a.id} name={a.name} category={a.category} size={44} verdict={markOf(v)} />
          <span className="min-w-0">
            <span className="block truncate text-sub font-semibold">{a.name}</span>
            <span className="block truncate text-small text-foreground/80">
              {a.category}
              {a.onchainAgentId ? `, ${a.onchainAgentId}` : ''}
              {isOurWallet(holder) ? ', our own' : ''}
            </span>
          </span>
        </span>
        <span className="col-span-2 row-start-2 min-w-0 lg:col-span-1 lg:row-start-auto lg:pl-3">
          <ScoreRail score={s} />
        </span>
        <span className="text-right text-sub font-semibold tabular-nums">
          <span className="sr-only">Score </span>
          {s}
        </span>
        <span className="col-span-2 row-start-3 text-small lg:col-span-1 lg:row-start-auto lg:pl-3">
          <span className={cn('font-medium', answer ? answer.tone : 'text-foreground/80')}>{answer ? answer.words : 'Press to look it up'}</span>
        </span>
      </button>
    </li>
  )
}

export default function Explorer() {
  usePageMeta({
    title: `Look up an agent | ${APP_NAME}`,
    description:
      'Look up an AI agent by its number or its address. See who holds it, whether it proved its wallet, how it has behaved, and whether to pay it. Read live, free, no account.',
    canonical: 'https://a-identity.xyz/explorer',
  })

  const [sp, setSp] = useSearchParams()
  const initialQ = sp.get('q') || EXAMPLE
  const awake = useAwake()
  // On a saved page the effect that asks the question puts it into the field too.
  const [query, setQuery] = useState(plainOf(awake ? initialQ : EXAMPLE))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [identity, setIdentity] = useState<AgentIdentity | null>(null)
  const [reputation, setReputation] = useState<Reputation | null>(null)
  const [recordRead, setRecordRead] = useState<RecordRead>('no-record')
  const [list, setList] = useState<ListRead>('none')
  /** What the answer on the page is about. Null until there is one. */
  const [shown, setShown] = useState<Asked | null>(null)
  const [board, setBoard] = useState<RankedAgent[]>([])
  const [holders, setHolders] = useState<Record<string, string | null>>({})
  const [boardLoading, setBoardLoading] = useState(true)
  /** The newest lookup. A slower, older one must not put its answer over it. */
  const turn = useRef(0)
  /** What was asked last, so a code can be asked for by the name that stands in the field. */
  const asked = useRef<Asked>({ q: initialQ, shown: plainOf(initialQ) })

  async function lookup({ q, shown: words }: Asked) {
    const mine = ++turn.current
    setLoading(true)
    setError(null)
    const startedAt = performance.now()
    const { identity: id, list: listed, reputation: rep, read } = await readPayee(q)
    // The gate decides when the token is in its window, and the colour of the stage goes with it.
    await tokenIsIn(startedAt)
    if (mine !== turn.current) return
    // A link can carry the code of a record. Now that it has been read, the agent's name takes its place.
    const said = words === q && rep?.name && /^agent_/.test(q) ? rep.name : words
    if (said !== words) {
      asked.current = { q, shown: said }
      setQuery((now) => (now === words ? said : now))
    }
    setIdentity(id)
    setList(listed)
    setReputation(rep)
    setRecordRead(read)
    setShown({ q, shown: said })
    setError(gaveUp(id?.owner) ? null : emptyReadMessage(read, !id && !rep))
    setLoading(false)
  }

  /** Asks, and puts the question into the address, so a reload or a copied link gives the same answer. */
  function ask(next: Asked) {
    if (!next.q) return
    asked.current = next
    setQuery(next.shown)
    if (next.q === initialQ) void lookup(next)
    else setSp({ q: next.q })
  }

  // The address decides what is looked up: after a question here, a link, and the browser's way back.
  useEffect(() => {
    if (asked.current.q !== initialQ) asked.current = { q: initialQ, shown: plainOf(initialQ) }
    setQuery(asked.current.shown)
    void lookup(asked.current)
  }, [initialQ])

  useEffect(() => {
    void getRanking().then((r) => {
      // Anybody can add an agent and give it any name. Only one with a payment that arrived stands here,
      // so a name somebody typed never looks like a customer of ours.
      const rows = r.ok
        ? r.data
            .filter((a) => (a.reputation?.settledOnchain ?? 0) > 0)
            .sort((x, y) => (y.reputation?.score ?? 0) - (x.reputation?.score ?? 0))
            .slice(0, 12)
        : []
      setBoard(rows)
      setBoardLoading(false)
      // The ranking does not say who holds an agent, and the list has to: which ones are our own, and
      // which are held by an address we gave up. A read that fails leaves its row as it was.
      for (const a of rows) void holderOf(a).then((holder) => setHolders((h) => ({ ...h, [a.id]: holder })))
    })
  }, [])

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    // Count that a lookup happened and roughly what kind, never what was looked
    // up: the query is a wallet address or an agent id, and neither belongs in
    // an analytics payload.
    track('agent_lookup', { kind: /^0x/i.test(query.trim()) ? 'address' : /^#?\d+$/.test(query.trim()) ? 'token_id' : 'name' })
    const typed = query.trim()
    ask(asked.current.shown === typed ? asked.current : { q: typed, shown: typed })
  }

  const verdict = previewVerdict({
    score: reputation?.score ?? 0,
    kya: reputation?.kya,
    verified: hasPublicId(list, reputation?.onchain),
    sybil: reputation?.sybil?.level,
    read: recordRead,
    adverseRecord: adverseRecordOf(reputation),
    gaveUp: gaveUp(identity?.owner) !== null,
  })
  const answer = answerOf(verdict, recordRead)
  const gate = loading ? 'looking' : shown ? answer.state : 'idle'
  /** True while the page still shows the agent it chose itself. */
  const example = (!awake || !sp.get('q')) && query === EXAMPLE
  useAnswerFocus(!loading && shown !== null, turn.current)
  const activeKey = reputation?.name && shown ? shown.q : null
  /** One pressed further down the page: the answer is at the top. */
  const pick = (next: Asked) => {
    window.scrollTo({ top: 0 })
    ask(next)
  }
  const pickRow = (a: RankedAgent) => pick(a.onchainAgentId ? { q: a.onchainAgentId, shown: a.onchainAgentId } : { q: a.id, shown: a.name })
  const row = (a: RankedAgent, i: number) => <BoardRow key={a.id} a={a} holder={holders[a.id]} place={i + 1} active={activeKey != null && (a.onchainAgentId === activeKey || a.id === activeKey)} onPick={pickRow} />

  return (
    <ThemeScope className="min-h-screen">
      <main>
        <CheckStage
          title="Look up an agent."
          lede={`Who it is, how it has behaved, and whether to pay it. Read live on ${IDENTITY_CHAIN_COUNT} networks, test networks included.`}
          gate={gate}
          words={gate === 'looking' || gate === 'idle' ? undefined : answer.words}
        >
          <AddressField
            id="explorer-q"
            action="/explorer"
            label="Agent number or owner address"
            placeholder="849980 or 0x..."
            hint={example ? 'An example to start with: our own agent, read live. Free, no account.' : 'Free, no account.'}
            value={query}
            onChange={setQuery}
            onSubmit={onSubmit}
            button="Look up"
            busy={loading}
            busyLabel="Reading"
          />
        </CheckStage>

        <AnswerRegion busy={loading} said={loading ? 'Reading.' : shown ? `${shown.shown}: ${answer.words}.` : ''}>
          {loading || !shown ? (
            <AnswerFloor state="looking" title="Reading." lead="Its entry on the public lists and our record of it.">
              <Reading />
            </AnswerFloor>
          ) : error ? (
            <AnswerFloor state="error" title="Nothing to show for this one.">
              <Notice tone="careful">{error}</Notice>
            </AnswerFloor>
          ) : (
            <AnswerFloor state={answer.state} title={`${answer.words}.`} under={<Who identity={identity} reputation={reputation} verdict={verdict} query={shown.shown} example={example && shown.q === EXAMPLE} />}>
              {/* A bare number that exists on more than one network does not identify
                  one agent, so say that instead of letting the first chain's result read
                  as the answer. Each candidate is a one-click, unambiguous lookup. */}
              {identity?.ambiguity && (
                <Notice tone="careful" title="This number is not unique">
                  <p>
                    Agent number {identity.tokenId} exists on {identity.ambiguity.matches.length} networks, so the number alone does not name one agent. Choose the one you mean.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {identity.ambiguity.matches.map((m) => (
                      <button
                        key={m.caip}
                        type="button"
                        onClick={() => pick({ q: m.caip, shown: plainOf(m.caip) })}
                        className="inline-flex min-h-11 flex-wrap items-center gap-x-3 rounded-full bg-background px-5 py-2 text-left text-small text-foreground transition-colors duration-200 hover:bg-row focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="font-medium">{named(CHAIN_BY_ID[m.chain as ChainId] ? networkWithMoney(CHAIN_BY_ID[m.chain as ChainId]) : m.chain)}</span>
                        <span className="break-hash font-mono text-tiny text-foreground/80">{short(m.owner)}</span>
                      </button>
                    ))}
                  </div>
                </Notice>
              )}
              <div className={identity?.ambiguity ? 'mt-4 sm:mt-6' : undefined}>
                <h3 className="mb-6 text-title font-semibold">Why: four questions, read live</h3>
                {/* The list sets its own sizes; here they are the ones of this page. */}
                <VerifyStepper identity={identity} list={list} reputation={reputation} recordRead={recordRead} query={shown.shown} className="[&_h4]:text-sub [&_b]:!text-[length:inherit]" />
              </div>
              <Folds>
                <Fold title="Does the amount matter?" size="sm">
                  It does, and this page does not ask for one. The paid check takes your amount into account. See the prices{' '}
                  <Link to="/arc#pay" className={link}>
                    on Arc
                  </Link>{' '}
                  or{' '}
                  <Link to="/check/algorand" className={link}>
                    on Algorand
                  </Link>
                  . They cost less on Arc.
                </Fold>
                <Fold title="For developers" size="sm">
                  <div data-dev="" className="space-y-3 [overflow-wrap:anywhere]">
                    <p>
                      The answer in the API: <code className="font-mono text-small text-foreground">{verdict ?? 'no verdict'}</code>. This page previews it; the paid{' '}
                      <code className="font-mono text-small text-foreground">risk_check</code> decides.
                    </p>
                    <p>
                      Registered: ERC-8004 identity registry{identity ? `, read on ${identity.chain ?? 'chain'}, token ${identity.partial ? 'number not listed by the public RPC' : identity.tokenId}` : ', nothing found'}. Wallet proof: KYA{' '}
                      <code className="font-mono text-small text-foreground">{reputation?.kya ?? 'none'}</code>, attested in the ValidationRegistry where there is one. Same-owner signals:
                      Sybil <code className="font-mono text-small text-foreground">{reputation?.sybil?.level ?? 'not read'}</code>.
                    </p>
                    {reputation?.onchainAttestation && <p>Public copy of the score: ERC-8004 ReputationRegistry. {reputation.onchainAttestation.caveat}</p>}
                    {identity?.ambiguity && (
                      <ul className="space-y-1">
                        {identity.ambiguity.matches.map((m) => (
                          <li key={m.caip}>
                            <code className="break-all font-mono text-small text-foreground">{m.caip}</code>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </Fold>
              </Folds>
            </AnswerFloor>
          )}
        </AnswerRegion>

        {shown && !error && <ScoreFloor reputation={reputation} verdict={verdict} recordRead={recordRead} list={list} />}

        {(boardLoading || board.length > 0) && (
          <Band tone="white">
            <BandHead title="Agents with payments on record, by score." lede="The score comes from our own record of payments that went through, test money included. Press one to look it up." />
            {board.length === 0 ? (
              <ul aria-hidden="true" className="border-t border-border">
                {[0, 1, 2, 3].map((i) => (
                  <li key={i} className="flex min-h-[84px] items-center gap-4 border-b border-border">
                    <span className="h-11 w-11 animate-pulse rounded-full bg-foreground/[0.08] motion-reduce:animate-none" />
                    <span className="h-5 w-40 animate-pulse rounded-full bg-foreground/[0.08] motion-reduce:animate-none" />
                  </li>
                ))}
              </ul>
            ) : (
              <>
                <ol className="border-t border-border">{board.slice(0, 6).map(row)}</ol>
                {board.length > 6 && (
                  <Fold title={`${board.length - 6} more`} className="border-b-0 [&>div]:max-w-none [&>div]:pr-0">
                    <ol start={7} className="border-t border-border text-foreground">{board.slice(6).map((a, i) => row(a, i + 6))}</ol>
                  </Fold>
                )}
              </>
            )}
          </Band>
        )}

        <Band>
          <Split title="Who you can look up here." lede="Agents have public lists, like companies have a register. This page reads those lists and our own record.">
            <Reach
              can={['An agent, by its number. Two networks can use the same number, and then we ask which one you mean.', 'The holder of an agent, by an address that starts with 0x.']}
              cannot={[
                'A bank account or a card shop.',
                <>
                  A plain address, a coin or a payment link.{' '}
                  <Link to="/check" className={cn(link, '-my-3 inline-flex min-h-11 items-center')}>
                    Check it here
                  </Link>
                  , free and without an account.
                </>,
              ]}
            />
          </Split>
        </Band>

        {/* Totals of the guardrail. Renders nothing until the backend answers. */}
        <TractionPanel />
      </main>
      <SiteFooter call={{ title: 'Ask before every payment.', text: 'See where the check goes in your product, or tell us who your agents pay.', to: '/how-it-works', label: 'Put it in your product', second: { href: '/contact', label: 'Talk to us' } }} />
    </ThemeScope>
  )
}
