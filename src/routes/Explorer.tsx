import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import AgentAvatar from '../components/AgentAvatar'
import SiteHeader from '../components/site/SiteHeader'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import TractionPanel from '../components/landing/TractionPanel'
import VerifyStepper from '../components/landing/VerifyStepper'
import { type OwlVerdict } from '../components/brand/OwlMark'
import { answerOf } from '../components/product/answer'
import { ScoreRail } from '../components/product/ScoreRail'
import { AddressField } from '../components/site/AddressField'
import { CopyButton } from '../components/site/CopyButton'
import { Fold, Folds } from '../components/site/Fold'
import { Gate } from '../components/site/Gate'
import { Notice } from '../components/site/Notice'
import PageStage from '../components/site/PageStage'
import { Tag } from '../components/site/Tag'
import { DisplayHeading, Lede } from '../components/ui/display'
import { SectionShell } from '../components/ui/section'
import { APP_NAME } from '../lib/brand'
import { CHAINS, CHAIN_BY_ID, type ChainId } from '../lib/chains'
import { usePageMeta } from '../lib/head'
import { short } from '../lib/format'
import { gradeOf } from '../lib/reputation-bands'
import { readPayee, getLeaderboard, type AgentIdentity, type Reputation, type FeedAgent } from '../lib/mcp-client'
import { adverseRecordOf, emptyReadMessage, NO_VERDICT_NOTE, previewVerdict, rosterVerdict, type RecordRead } from '../lib/trust-preview'
import { cn } from '../lib/utils'
import { track } from '../lib/analytics'
import '../styles/product.css'

/**
 * /explorer: look up any agent.
 *
 * The gate in the header is the answer: it looks while the two reads run and then says what
 * they came to. Under it stand the reasons, four live reads. A lookup starts by itself with the
 * agent in ?q=, or with one of ours, so the page is never an empty form. Below are the agents
 * with the highest score, each with its score as a length of rail, and the guardrail's own
 * numbers.
 */

/** How many chains a lookup actually dials, counted from the generated registry rather
 *  than written down: the copy said "on Circle Arc" while five more chains were live. */
const IDENTITY_CHAIN_COUNT = CHAINS.filter((c) => c.identityLive).length

const link = 'font-medium text-accent underline underline-offset-4 hover:no-underline dark:text-[#b79cff]'

const markOf = (v: string | null): OwlVerdict => (v ? (v.toLowerCase() as OwlVerdict) : 'neutral')

/**
 * The score's on-chain anchor, as get_reputation returns it. A standing one links its feedback tx. One
 * the validator that wrote it has revoked (`revoked`, mcp/src/asp/attestations.ts) is history: it links
 * the revocation with its date and the feedback with the day it was written, and never offers itself as
 * an anchor of the score above, which is computed live either way. The backend's caveat is its title.
 */
function AnchorLine({ attestation: a }: { attestation: NonNullable<Reputation['onchainAttestation']> }) {
  if (a.revoked) {
    const writtenOn = /^\d{4}-\d{2}-\d{2}/.exec(a.attestedAt)?.[0]
    return (
      <p title={a.caveat}>
        <a href={a.revoked.txUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-warn underline underline-offset-4 hover:no-underline">
          Anchor revoked {a.revoked.revokedOn}
        </a>{' '}
        by the validator that{' '}
        <a href={a.txUrl} target="_blank" rel="noopener noreferrer" className={link}>
          wrote it{writtenOn ? ` on ${writtenOn}` : ''}
        </a>
        , so nothing on chain anchors the score above.
      </p>
    )
  }
  return (
    <p>
      <a href={a.txUrl} target="_blank" rel="noopener noreferrer" className={link}>
        This score is also written on chain
      </a>
      , in the ERC-8004 ReputationRegistry. Verify it there, not just here.
    </p>
  )
}

/** What the score is made of, for the reader who wants the parts. */
function ScoreParts({ reputation: r }: { reputation: Reputation }) {
  const bd = r.breakdown
  const beh = r.behavioral
  const rows: (readonly [string, ReactNode] | null | undefined | false)[] = [
    bd && (['Settlement', `${bd.settlement} of 600`] as const),
    bd && (['Validation', `${bd.validation} of 240`] as const),
    bd && (['Tenure', `${bd.tenure} of 160`] as const),
    bd && typeof bd.behavior === 'number' && (['Behavior in jobs', bd.behavior >= 0 ? `+${bd.behavior}` : String(bd.behavior)] as const),
    beh && (['Completed jobs', beh.completedJobs] as const),
    beh && (['Contested jobs', beh.contestedJobs] as const),
    beh && (['Dispute rate', `${Math.round(beh.disputeRate * 100)}%`] as const),
    beh && (['Average rating', beh.avgRating != null ? `${beh.avgRating.toFixed(1)} of 5` : 'not rated yet'] as const),
    typeof r.settledOnchain === 'number' && (['Settled on chain', `${r.settledOnchain}${r.settledUsd ? `, $${r.settledUsd}` : ''}`] as const),
  ]
  return (
    <dl className="grid gap-x-10 sm:grid-cols-2">
      {rows.map(
        (row) =>
          row && (
            <div key={row[0]} className="flex items-baseline justify-between gap-4 border-b border-foreground/10 py-2.5">
              <dt>{row[0]}</dt>
              <dd className="font-semibold tabular-nums text-foreground">{row[1]}</dd>
            </div>
          ),
      )}
    </dl>
  )
}

function Who({ identity, reputation, recordRead, query }: { identity: AgentIdentity | null; reputation: Reputation | null; recordRead: RecordRead; query: string }) {
  // A resolved on-chain identity (ownerOf succeeded) IS the registration proof. Do NOT
  // read `identity.valid` here: the backend deliberately pins it to false (a tokenURI
  // self-claim is never trusted), so using it would wrongly read every resolved agent as unidentified.
  const verified = Boolean(identity) || reputation?.onchain === 'registered'
  const score = reputation?.score ?? 0
  const verdict = previewVerdict({ score, kya: reputation?.kya, verified, sybil: reputation?.sybil?.level, read: recordRead, adverseRecord: adverseRecordOf(reputation) })
  const unreadable = recordRead === 'unreadable'
  const owner = identity?.owner
  // The chain the identity was actually READ on decides the label, the fallback name and
  // the explorer link. This used to be a two-way ternary that sent almost every agent
  // to Arcscan and called it "Arc testnet", so a Celo or Robinhood agent got the wrong name
  // and a dead link. An unknown slug shows itself and links nowhere rather than claiming a chain.
  const chain = identity?.chain ? CHAIN_BY_ID[identity.chain as ChainId] : undefined
  const chainLabel = chain ? `${chain.shortName} ${chain.testnet ? 'testnet' : 'mainnet'}` : identity?.chain
  const ownerUrl = owner && /^0x[0-9a-fA-F]{40}$/.test(owner) && chain?.explorer ? `${chain.explorer}/address/${owner}` : null
  const name =
    reputation?.name ||
    (identity && !identity.partial ? `Agent #${identity.tokenId}` : identity?.partial ? `${chain?.shortName ?? 'On-chain'} agent` : query)
  const sybil = reputation?.sybil

  return (
    <div>
      <div className="flex items-start gap-4">
        <AgentAvatar seed={owner || identity?.tokenId?.toString() || query} size={64} verdict={markOf(verdict)} />
        <div className="min-w-0">
          <h2 className="break-hash text-[clamp(1.625rem,1.3rem+1.3vw,2.375rem)] font-semibold leading-[1.08] tracking-[-0.03em]">{name}</h2>
          <p className="mt-1.5 text-[15px] text-foreground/75">
            {[identity && !identity.partial ? `Agent ${identity.tokenId}` : null, chainLabel].filter(Boolean).join(', ') || 'No identity on chain'}
          </p>
        </div>
      </div>

      {(reputation?.kya === 'revoked' || reputation?.kya === 'verified' || sybil?.level === 'high' || sybil?.level === 'medium') && (
        <div className="mt-4 flex flex-wrap gap-2">
          {reputation?.kya === 'revoked' && <Tag tone="stop">Wallet proof taken back</Tag>}
          {reputation?.kya === 'verified' && <Tag>Wallet proven</Tag>}
          {(sybil?.level === 'high' || sybil?.level === 'medium') && (
            <Tag tone={sybil.level === 'high' ? 'stop' : 'careful'}>
              May have paid itself: {sybil.selfDealt} of {sybil.jobs} jobs
            </Tag>
          )}
        </div>
      )}

      {owner && (
        <div className="mt-4 flex flex-wrap items-center gap-x-2 text-[15px]">
          <span className="text-foreground/75">Owner</span>
          {ownerUrl ? (
            <a href={ownerUrl} target="_blank" rel="noopener noreferrer" className={cn('inline-flex min-h-11 items-center gap-1.5 font-mono', link)}>
              {short(owner, 6)} <ArrowUpRight size={14} aria-hidden="true" />
              <span className="sr-only">, on the block explorer</span>
            </a>
          ) : (
            <span className="font-mono">{short(owner, 6)}</span>
          )}
          <CopyButton value={owner} what="the owner's address" />
        </div>
      )}
      {identity?.partial && <p className="mt-2 text-[15px] text-foreground/75">The identity is held on chain. Search by token number for the full record.</p>}

      <div className="mt-8 rounded-[28px] bg-card p-6 sm:p-8">
        <h3 className="text-[17px] font-medium">Score</h3>
        {reputation ? (
          <>
            <p className="mt-2 flex flex-wrap items-baseline gap-x-3">
              <span className="text-[clamp(3rem,2.2rem+3vw,4.5rem)] font-semibold leading-none tracking-[-0.045em] tabular-nums">{score}</span>
              <span className="text-[17px] text-foreground/75">of 1000, {gradeOf(score).label.toLowerCase()} ({gradeOf(score).tier})</span>
            </p>
            <ScoreRail score={score} size="lg" className="mt-6" />
            {!verdict && <p className="mt-6 text-[15px] leading-relaxed text-foreground/80">{NO_VERDICT_NOTE}</p>}
          </>
        ) : (
          <p className="mt-2 text-[17px] leading-relaxed text-foreground/80">
            {unreadable
              ? 'The reputation could not be read just now, so this page gives no verdict. Try again in a few seconds, and do not pay on this.'
              : 'No platform record, so we do not know how it has behaved. That does not mean it is bad, and it does not mean it is clean.'}
          </p>
        )}
        {reputation?.onchainAttestation && (
          <div className="mt-6 text-[15px] leading-relaxed text-foreground/75">
            <AnchorLine attestation={reputation.onchainAttestation} />
          </div>
        )}
      </div>
    </div>
  )
}

/** The shape of an answer, while the first one is on its way. */
function Waiting() {
  const bar = 'animate-pulse rounded-lg bg-foreground/[0.08] motion-reduce:animate-none'
  return (
    <div aria-hidden="true" className="grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <div>
        <div className="flex gap-4">
          <div className={cn('h-16 w-16', bar)} />
          <div className="flex-1 space-y-3 pt-1"><div className={cn('h-8 w-3/5', bar)} /><div className={cn('h-4 w-2/5', bar)} /></div>
        </div>
        <div className="mt-8 h-[240px] rounded-[28px] bg-card" />
      </div>
      <div className="border-t border-foreground/15">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex gap-4 border-b border-foreground/15 py-5">
            <div className={cn('h-10 w-10 shrink-0 rounded-full', bar)} />
            <div className="flex-1 space-y-3 pt-2"><div className={cn('h-5 w-2/5', bar)} /><div className={cn('h-4 w-4/5', bar)} /></div>
          </div>
        ))}
      </div>
    </div>
  )
}

function BoardRow({ a, place, active, onPick }: { a: FeedAgent; place: number; active: boolean; onPick: (q: string) => void }) {
  const s = a.reputation?.score ?? 0
  const v = rosterVerdict(s, a.kya)
  // The list does not carry what a record holds against an agent, so under 200 it says nothing:
  // pressing the row runs the full read.
  const answer = v ? answerOf(v, 'record') : null
  return (
    <li className="border-b border-foreground/15">
      <button
        type="button"
        onClick={() => onPick(a.onchainAgentId || a.id)}
        aria-current={active ? 'true' : undefined}
        className={cn(
          '-mx-3 grid w-[calc(100%+24px)] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-3 rounded-lg px-3 py-4 text-left transition-colors duration-150 hover:bg-foreground/[0.04] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:grid-cols-[28px_minmax(0,300px)_minmax(0,1fr)_64px_150px] lg:mx-0 lg:w-full lg:px-2',
          active && 'bg-foreground/[0.05]',
        )}
      >
        <span className="hidden text-[15px] tabular-nums text-foreground/70 lg:block">{place}</span>
        <span className="flex min-w-0 items-center gap-3.5">
          <AgentAvatar seed={a.onchainAgentId || a.id} size={44} verdict={markOf(v)} />
          <span className="min-w-0">
            <span className="block truncate text-[17px] font-semibold leading-snug">{a.name}</span>
            <span className="block truncate text-[15px] text-foreground/70">
              {a.category}
              {a.onchainAgentId ? `, ${a.onchainAgentId}` : ''}
            </span>
          </span>
        </span>
        <span className="col-span-2 row-start-2 min-w-0 lg:col-span-1 lg:row-start-auto lg:pl-3">
          <ScoreRail score={s} />
        </span>
        <span className="text-right text-xl font-semibold tabular-nums tracking-[-0.02em]">
          <span className="sr-only">Score </span>
          {s}
        </span>
        <span className="col-span-2 row-start-3 text-[15px] lg:col-span-1 lg:row-start-auto lg:pl-3">
          <span className={cn('font-medium', answer ? answer.tone : 'text-foreground/70')}>{answer ? answer.words : 'Open to check'}</span>
          {/* Shown only for agents whose owner published their badge; the rest say nothing here. */}
          {a.guardrails?.published && <span className="block text-foreground/70">Limits: {a.guardrails.label ?? a.guardrails.level}</span>}
        </span>
      </button>
    </li>
  )
}

export default function Explorer() {
  usePageMeta({
    title: `Trust Explorer · ${APP_NAME}`,
    description:
      'Look up any agent by its ERC-8004 id and watch the verification run: on-chain identity, KYA attestation, reputation, and the verdict a payer would act on.',
    canonical: 'https://a-identity.xyz/explorer',
  })

  const [sp] = useSearchParams()
  const initialQ = sp.get('q') || '849980'
  const [query, setQuery] = useState(initialQ)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [identity, setIdentity] = useState<AgentIdentity | null>(null)
  const [reputation, setReputation] = useState<Reputation | null>(null)
  const [recordRead, setRecordRead] = useState<RecordRead>('no-record')
  const [shown, setShown] = useState('')
  const [board, setBoard] = useState<FeedAgent[]>([])
  const [boardLoading, setBoardLoading] = useState(true)
  const topRef = useRef<HTMLElement>(null)
  /** The newest lookup. A slower, older one must not put its answer over it. */
  const turn = useRef(0)

  async function lookup(raw: string, scroll = false) {
    const q = raw.trim()
    if (!q) return
    const mine = ++turn.current
    setLoading(true)
    setError(null)
    if (scroll) topRef.current?.scrollIntoView({ block: 'start' })
    const { identity: id, reputation: rep, read } = await readPayee(q)
    if (mine !== turn.current) return
    setIdentity(id)
    setReputation(rep)
    setRecordRead(read)
    setShown(q)
    setError(emptyReadMessage(read, !id && !rep))
    setLoading(false)
  }

  // Runs again when a link changes ?q= while the page is open.
  useEffect(() => {
    setQuery(initialQ)
    void lookup(initialQ)
  }, [initialQ])

  useEffect(() => {
    void getLeaderboard().then((r) => {
      if (r.ok) setBoard(r.data.filter((a) => (a.reputation?.score ?? 0) > 0).slice(0, 12))
      setBoardLoading(false)
    })
  }, [])

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    // Count that a lookup happened and roughly what kind, never what was looked
    // up: the query is a wallet address or an agent id, and neither belongs in
    // an analytics payload.
    track('agent_lookup', { kind: /^0x/i.test(query.trim()) ? 'address' : /^#?\d+$/.test(query.trim()) ? 'token_id' : 'name' })
    void lookup(query)
  }

  const verdict = previewVerdict({
    score: reputation?.score ?? 0,
    kya: reputation?.kya,
    verified: Boolean(identity) || reputation?.onchain === 'registered',
    sybil: reputation?.sybil?.level,
    read: recordRead,
    adverseRecord: adverseRecordOf(reputation),
  })
  const answer = answerOf(verdict, recordRead)
  const gate = loading ? 'looking' : shown ? answer.state : 'idle'
  const activeKey = reputation?.name ? shown : null
  const pick = (q: string) => {
    setQuery(q)
    void lookup(q, true)
  }
  const row = (a: FeedAgent, i: number) => <BoardRow key={a.id} a={a} place={i + 1} active={activeKey != null && (a.onchainAgentId === activeKey || a.id === activeKey)} onPick={pick} />

  return (
    <ThemeScope className="min-h-screen">
      <SiteHeader />
      <main ref={topRef} className="scroll-mt-20">
        <PageStage
          title="Look up any agent."
          lede={`Who it is, how it has behaved, and whether to pay it. Read live on ${IDENTITY_CHAIN_COUNT} chains.`}
          coin={false}
          prop={{ node: <Gate state={gate} words={gate === 'looking' || gate === 'idle' ? undefined : answer.words} className="explorer-gate mr-2 sm:mr-6 lg:mt-8" /> }}
        >
          <AddressField
            id="explorer-q"
            action="/explorer"
            label="Agent number or owner address"
            placeholder="849980 or 0x..."
            hint="Free, no account."
            value={query}
            onChange={setQuery}
            onSubmit={onSubmit}
            button="Look up"
            busy={loading}
            busyLabel="Reading"
          />
        </PageStage>

        <SectionShell size="tight" className="pt-14 sm:pt-16">
          <p aria-live="polite" className="sr-only">
            {loading ? 'Reading.' : shown ? `${shown}: ${answer.words}.` : ''}
          </p>
          {error && !loading ? (
            <Notice tone="careful" className="max-w-[680px]" title="Nothing to show for this one">
              {error}
            </Notice>
          ) : !shown || (loading && !identity && !reputation) ? (
            <Waiting />
          ) : (
            <div aria-busy={loading} className={cn('transition-opacity duration-150', loading && 'opacity-45')}>
              {/* A bare token id that exists on more than one chain does not identify
                  one agent, so say that instead of letting the first chain's result read
                  as the answer. Each candidate is a one-click, unambiguous lookup. */}
              {identity?.ambiguity && (
                <Notice tone="careful" title="This number is not unique" className="mb-12">
                  <p>{identity.ambiguity.note}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {identity.ambiguity.matches.map((m) => (
                      <button
                        key={m.caip}
                        type="button"
                        onClick={() => pick(m.caip)}
                        className="inline-flex min-h-11 flex-wrap items-center gap-x-3 rounded-[22px] bg-card px-4 py-2 text-left text-[15px] text-foreground transition-colors duration-150 hover:bg-foreground/[0.08] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="font-medium">{CHAIN_BY_ID[m.chain as ChainId]?.name ?? m.chain}</span>
                        <span className="break-hash font-mono text-[13px] text-foreground/75">{short(m.owner)}</span>
                      </button>
                    ))}
                  </div>
                </Notice>
              )}
              <div className="grid items-start gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
                <Who identity={identity} reputation={reputation} recordRead={recordRead} query={shown} />
                <div className="min-w-0">
                  <h3 className="mb-4 text-[clamp(1.25rem,1.14rem+0.5vw,1.625rem)] font-semibold leading-tight tracking-[-0.018em]">Why: four live reads</h3>
                  <VerifyStepper identity={identity} reputation={reputation} recordRead={recordRead} query={shown} />
                </div>
              </div>
              <Folds className="mt-12">
                {reputation && (
                  <Fold title="What the score is made of" size="sm">
                    <ScoreParts reputation={reputation} />
                    <p className="mt-5">
                      The same record always gives the same score, and{' '}
                      <a href="https://a-identity-asp.onrender.com/methodology" target="_blank" rel="noopener noreferrer" className={link}>
                        you can work it out yourself
                      </a>
                      .
                    </p>
                  </Fold>
                )}
                <Fold title="Does the amount matter?" size="sm">
                  It does, and this page does not ask for one. The paid check on{' '}
                  <Link to="/check" className={link}>
                    check before you pay
                  </Link>{' '}
                  takes your amount into account.
                </Fold>
              </Folds>
            </div>
          )}
        </SectionShell>

        {(boardLoading || board.length > 0) && (
          <SectionShell>
            <DisplayHeading>Highest scores.</DisplayHeading>
            <Lede className="mt-4">The further the rail reaches, the more real history an agent has with us. Press one to look it up.</Lede>
            {board.length === 0 ? (
              <ul aria-hidden="true" className="mt-10 border-t border-foreground/15">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <li key={i} className="flex items-center gap-4 border-b border-foreground/15 py-4">
                    <span className="h-11 w-11 animate-pulse rounded-xl bg-foreground/[0.08] motion-reduce:animate-none" />
                    <span className="h-5 w-40 animate-pulse rounded-lg bg-foreground/[0.08] motion-reduce:animate-none" />
                  </li>
                ))}
              </ul>
            ) : (
              <>
                <ol className="mt-10 border-t border-foreground/15">{board.slice(0, 6).map(row)}</ol>
                {board.length > 6 && (
                  <Fold title={`${board.length - 6} more`} size="sm" className="border-b-0 [&>div]:max-w-none [&>div]:pr-0">
                    <ol start={7} className="border-t border-foreground/15 text-foreground">{board.slice(6).map((a, i) => row(a, i + 6))}</ol>
                  </Fold>
                )}
              </>
            )}
          </SectionShell>
        )}

        {/* Totals of the guardrail. Renders nothing until the backend answers. */}
        <TractionPanel />
      </main>
      <SiteFooter call={{ title: 'About to pay someone?', text: 'Put in the address first. The check is free, no account.', to: '/check', label: 'Check it' }} />
    </ThemeScope>
  )
}
