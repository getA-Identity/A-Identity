import '../styles/proof.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import ChainLogo from '../components/app/ChainLogo'
import Skyline, { type SkyView } from '../components/proof/Skyline'
import { Chip, InkBlock, OutLink, linkClass } from '../components/proof/parts'
import { mergeNewest, newestOf, type Newest, type RawDoc } from '../components/proof/newest'
import { towersOf, type Tower } from '../components/proof/sky'
import { plural } from '../components/proof/words'
import LiveProof from '../components/sections/LiveProof'
import SiteFooter from '../components/sections/SiteFooter'
import { Fold, Folds } from '../components/site/Fold'
import { Notice } from '../components/site/Notice'
import PageStage from '../components/site/PageStage'
import SiteHeader from '../components/site/SiteHeader'
import { LogTile, LogsReadLine } from '../components/stats/LogTile'
import { NetworkSplitTable } from '../components/stats/NetworkSplitTable'
import ThemeScope from '../components/ThemeScope'
import { Button } from '../components/ui/button'
import { DisplayHeading, Lede } from '../components/ui/display'
import { SectionShell } from '../components/ui/section'
import { apiFetch } from '../lib/api'
import { CHAINS } from '../lib/chains'
import { ago } from '../lib/format'
import { usePageMeta } from '../lib/head'
import { keepLastGoodSplit, readNetworkSplit, type NetworkSplit } from '../lib/settlement-networks'
import {
  SETTLEMENT_LOGS,
  chainName,
  fetchSeason,
  fetchSettlementLogs,
  okReads,
  type LogResults,
  type SeasonSummary,
} from '../lib/settlement-logs'

/**
 * /proof: every payment we can show, network by network, on one rail.
 *
 * The page answers three questions in order: how much has settled and where (the skyline), whose
 * money it was (the switch, and the ink block that says it in words), and what is newest. What a
 * reviewer needs after that is folded underneath: the same numbers as a table, how each log
 * counts, and what each network's own page holds.
 *
 * Two honesty rules shape it. The counts of transactions and contracts come from the rail index
 * in GET /api/proof/rails, which is local ledger data only, so this page never claims a live
 * read it did not perform: the network pages do that and this one links to them. And networks
 * with no page of their own are worked out against the generated chain registry rather than a
 * hand-written list, so a live chain with no published page says exactly that.
 *
 * The same document carries settlementsByNetwork: the Gateway and facilitator logs split by
 * network, internal apart from external, counted on each request. A backend that predates it
 * sends none, and those networks then show no answer instead of a guess.
 */

type RailNetwork = {
  chain: string
  name: string
  status: string
  testnet: boolean
  color: string
  agentTokenId: string | null
  contracts: number
  artifacts: number
  caveats: number
}

type Rail = {
  slug: string
  title: string
  lede: string
  chains: string[]
  networks: RailNetwork[]
  totals: { contracts: number; artifacts: number; caveats: number }
  mainnet: boolean
}

const REFRESH_MS = 60_000

async function getJson<T>(path: string): Promise<T> {
  const res = await apiFetch(path)
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
  return (await res.json()) as T
}

/**
 * Tolerate the older, thinner rail index.
 *
 * The site and the backend deploy from the same push but not at the same speed, so for a
 * few minutes this page can be talking to a backend that still returns the pre-index
 * shape: slug, title and chains, with no networks or totals. Rather than crash on a
 * missing array, fill the gaps from the chain registry we already ship in the bundle and
 * show no counts at all. A line with fewer facts is honest; a blank page is not.
 */
function normalize(raw: Partial<Rail>[]): Rail[] {
  return raw.map((r) => {
    const chains = r.chains ?? []
    const networks =
      r.networks ??
      chains.flatMap((id) => {
        const c = CHAINS.find((x) => x.id === id)
        return c
          ? [
              {
                chain: c.id,
                name: c.name,
                status: c.status,
                testnet: c.testnet,
                color: c.color,
                agentTokenId: null,
                contracts: 0,
                artifacts: 0,
                caveats: 0,
              },
            ]
          : []
      })
    return {
      slug: r.slug ?? '',
      title: r.title ?? r.slug ?? '',
      lede: r.lede ?? '',
      chains,
      networks,
      totals: r.totals ?? { contracts: 0, artifacts: 0, caveats: 0 },
      mainnet: r.mainnet ?? networks.some((n) => !n.testnet),
    }
  })
}

/** What the header can say in one glance, each read live. */
function LiveFact({ value, children }: { value: React.ReactNode | null; children: React.ReactNode }) {
  return (
    <div>
      <dt className="sr-only">{children}</dt>
      <dd>
        <span className="block text-[clamp(1.625rem,1.35rem+0.9vw,2.125rem)] font-semibold leading-none tracking-[-0.03em]">
          {value === null ? <span aria-label="Loading" className="block h-[0.8em] w-[2.2ch] animate-pulse rounded-md bg-current opacity-15 motion-reduce:animate-none" /> : value}
        </span>
        <span aria-hidden="true" className="mt-2 block max-w-[17ch] text-[15px] leading-snug text-foreground/75">
          {children}
        </span>
      </dd>
    </div>
  )
}

const WHO = {
  own: 'From our own wallet',
  retired: 'From an address we retired',
  other: 'From someone else',
} as const

const who = (r: Newest) => (r.payer ? WHO[r.payer] : 'Payer not labeled')

/** The newest payment of each network, one line each. */
function NewestList({ rows }: { rows: readonly Newest[] }) {
  return (
    <ul className="border-t border-foreground/15">
      {rows.map((r) => (
        <li key={r.chain} className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-foreground/15 py-4 sm:grid-cols-[44px_minmax(0,1.2fr)_minmax(0,1.1fr)_minmax(0,1fr)_auto]">
          <ChainLogo id={r.chain} size={44} />
          <span className="min-w-0 text-[17px] font-semibold leading-tight tracking-[-0.012em]">
            {r.name}
            <span className="mt-1 block text-[15px] font-normal tracking-normal text-foreground/75">
              {ago(r.ts)}
              <span className="sm:hidden">, {who(r).toLowerCase()}</span>
            </span>
          </span>
          <span className="col-start-2 text-[15px] leading-snug sm:col-start-auto">
            <span className="font-medium tabular-nums">{r.amount}</span>
            <span className="text-foreground/75 sm:block"> for {r.tool}</span>
          </span>
          <span className="hidden text-[15px] text-foreground/75 sm:block">{who(r)}</span>
          <span className="col-start-3 row-start-1 text-[15px] sm:col-start-auto sm:row-start-auto">
            {r.href ? (
              <OutLink href={r.href} mono={false}>
                Transaction
              </OutLink>
            ) : (
              <span className="text-foreground/75">Not on the chain yet</span>
            )}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** The skyline as rows and columns, for whoever would rather read it. */
function TowerTable({ towers }: { towers: readonly Tower[] }) {
  const cell = (t: Tower, n: number | null) => (t.state === 'ok' ? (n === null ? 'not told apart' : n.toLocaleString('en-US')) : t.state === 'none' ? 'no answer' : 'reading')
  return (
    <div className="proof-scroll" tabIndex={0} role="region" aria-label="Settled payments by network">
      <table className="w-full min-w-[33rem] text-left text-[15px] leading-snug">
        <caption className="sr-only">Settled payments by network, our own apart from everyone else&apos;s</caption>
        <thead className="border-b border-foreground/15 text-foreground/75">
          <tr>
            <th scope="col" className="py-2.5 pr-3 font-medium">Network</th>
            <th scope="col" className="px-3 py-2.5 text-right font-medium">Settled</th>
            <th scope="col" className="px-3 py-2.5 text-right font-medium">From our own wallets</th>
            <th scope="col" className="py-2.5 pl-3 text-right font-medium">From others</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-foreground/15 tabular-nums">
          {towers.map((t) => (
            <tr key={t.chain}>
              <th scope="row" className="py-3 pr-3 font-semibold text-foreground">
                {t.page ? (
                  <Link to={`/proof/${t.page}`} className="underline decoration-foreground/30 underline-offset-4 hover:decoration-current">
                    {t.name}
                  </Link>
                ) : (
                  t.name
                )}
                {t.cappedAt && <span className="block font-normal text-foreground/75">newest {t.cappedAt.toLocaleString('en-US')} its log keeps</span>}
                {t.partial && <span className="block font-normal text-warn">one of its two logs did not answer</span>}
              </th>
              <td className="px-3 py-3 text-right font-semibold text-foreground">{cell(t, t.count)}</td>
              <td className="px-3 py-3 text-right">{cell(t, t.external === null ? null : t.count - t.external)}</td>
              <td className="py-3 pl-3 text-right">{cell(t, t.external)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function ProofIndex() {
  const [rails, setRails] = useState<Rail[] | null>(null)
  // Keyed by log. A log that failed to answer is marked so, never shown as zero.
  const [logs, setLogs] = useState<LogResults>({})
  const [logsReadAt, setLogsReadAt] = useState<number | null>(null)
  const [newest, setNewest] = useState<Record<string, Newest[]>>({})
  const [season, setSeason] = useState<SeasonSummary | null>(null)
  // The Gateway and facilitator logs split by network, from the rail index. Null until a
  // backend sends one, and a backend deployed before the split sends none.
  const [split, setSplit] = useState<NetworkSplit | null>(null)
  const [railsAsked, setRailsAsked] = useState(false)
  const [failure, setFailure] = useState(false)
  const [view, setView] = useState<SkyView>('all')
  const loadSeq = useRef(0)

  usePageMeta({
    title: 'Live proof: every chain, every claim, one page | A-Identity',
    description:
      'One index of every on-chain claim A-Identity makes: the agents registered, the contracts deployed, the x402 settlements, and the transaction behind each one, per chain.',
    canonical: 'https://a-identity.xyz/proof',
  })

  const load = useCallback(() => {
    const seq = loadSeq.current + 1
    loadSeq.current = seq
    getJson<{ rails: Partial<Rail>[]; settlementsByNetwork?: unknown }>('/api/proof/rails')
      .then((data) => {
        if (seq !== loadSeq.current) return
        setRails(normalize(data.rails ?? []))
        // Like the logs: a refresh that loses a log keeps the last split that had them all.
        setSplit((prev) => keepLastGoodSplit(prev, readNetworkSplit(data.settlementsByNetwork)))
        setRailsAsked(true)
        setFailure(false)
      })
      .catch(() => {
        if (seq !== loadSeq.current) return
        setRailsAsked(true)
        setFailure(true)
      })
    // Every log, through the shared spec, each landing on its own. A refresh that fails
    // keeps the last good read; only a log never read says so.
    void fetchSettlementLogs({
      backend: async (path) => {
        const res = await apiFetch(path)
        // The rows are in the same document, so the newest payments are read off a copy of it
        // and nothing is asked for twice.
        if (res.ok)
          void res
            .clone()
            .json()
            .then((doc: RawDoc) => {
              if (seq === loadSeq.current) setNewest((prev) => ({ ...prev, [path]: newestOf(doc) }))
            })
            .catch(() => {
              /* the log itself reports a document it cannot read */
            })
        return res
      },
      onEach: (result) => {
        if (seq !== loadSeq.current) return
        setLogs((prev) => {
          const last = prev[result.spec.key]
          if (result.status === 'failed' && last?.status === 'ok') return prev
          return { ...prev, [result.spec.key]: result }
        })
        setLogsReadAt(result.readAt)
      },
    })
    // The season document counts Arc Mainnet checks from the same two logs; shown only
    // when it was actually read, never from a copy.
    void fetchSeason((path) => apiFetch(path)).then((s) => {
      if (seq === loadSeq.current && s) setSeason(s)
    })
  }, [])

  useEffect(() => {
    load()
    const id = window.setInterval(load, REFRESH_MS)
    return () => {
      loadSeq.current += 1
      window.clearInterval(id)
    }
  }, [load])

  /**
   * Live chains the published pages do not cover. Computed rather than listed, so the
   * day a chain goes live without a page this says so on its own.
   */
  const uncovered = useMemo(() => {
    if (!rails) return []
    const covered = new Set(rails.flatMap((r) => r.chains))
    return CHAINS.filter((c) => c.status === 'live' && !covered.has(c.id))
  }, [rails])

  /** Registry mainnets with a settled payment in any log. A count of networks, not of payments,
   *  so it can span logs without adding one log's payments to another's. X Layer is not one of
   *  them: its log is a fixed record, not a network we run on. */
  const read = okReads(logs)
  const settledMainnets = [
    ...new Set(read.flatMap((l) => l.networks).filter((caip) => CHAINS.some((c) => c.caip2 === caip && !c.testnet))),
  ]
  const towers = useMemo(() => towersOf({ logs, split, railsAsked, pages: rails }), [logs, split, railsAsked, rails])
  const latest = useMemo(() => mergeNewest(Object.values(newest)), [newest])
  // Every network was asked and none answered: the words for it, where a number would stand.
  const silent = towers.every((t) => t.state === 'none') ? 'No answer' : null
  const known = towers.filter((t) => t.state === 'ok' && t.external !== null)
  const mostlyOurs = known.length > 0 && known.filter((t) => t.count - (t.external ?? 0) > (t.external ?? 0)).length > known.length / 2
  const withOthers = known.filter((t) => (t.external ?? 0) > 0)

  return (
    <ThemeScope className="min-h-screen">
      <SiteHeader />
      <main>
        <PageStage title="Real payments, with receipts." lede="How many payments have settled on each network, whose they were, and where to open the transactions." prop={{ object: 'record' }}>
          <dl className="grid max-w-[560px] grid-cols-3 gap-x-5 sm:gap-x-8">
            <LiveFact value={settledMainnets.length > 0 || towers.some((t) => t.state === 'ok') ? settledMainnets.length : silent}>networks with payments</LiveFact>
            <LiveFact value={latest.length === 0 ? silent : ago(latest[0].ts)}>newest payment</LiveFact>
            <LiveFact value={read.length === 0 ? null : `${read.length} of ${SETTLEMENT_LOGS.length}`}>payment logs just read</LiveFact>
          </dl>
        </PageStage>

        <SectionShell id="skyline" className="pt-8 sm:pt-10">
          <Skyline
            towers={towers}
            view={view}
            onView={setView}
            title={<DisplayHeading>Taller means more payments.</DisplayHeading>}
            text={<Lede className="mt-3">Press a network to see what is behind its block.</Lede>}
          />

          {failure && !rails && (
            // True at any read, the saved page included (made with no backend to read): the index
            // loads live and has not loaded yet. Nothing about the backend being down.
            <Notice
              className="mt-8 max-w-[760px]"
              action={
                <Button variant="secondary" onClick={load}>
                  Try again
                </Button>
              }
            >
              The rail index on this page loads live from GET /api/proof/rails and the settlement logs, and it has not
              loaded yet. Give it a few seconds, or use the button to try again.
            </Notice>
          )}

          <Folds className="mt-10 max-w-[860px]">
            <Fold size="sm" title="The same numbers as a table">
              <TowerTable towers={towers} />
            </Fold>
          </Folds>
        </SectionShell>

        <SectionShell id="whose" className="py-0 sm:py-0">
          <InkBlock>
            <div className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
              <div>
                <DisplayHeading>{mostlyOurs ? 'Most of these payments are our own.' : 'We say which payments are our own.'}</DisplayHeading>
                <Button asChild variant="secondary" className="mt-7">
                  <a href="#skyline" onClick={() => setView('others')}>
                    See it without ours
                  </a>
                </Button>
              </div>
              <div className="space-y-5 text-[17px] leading-relaxed text-foreground/85">
                <p>
                  We paid ourselves to show that each network works from end to end. The money moved, and that is all it proves: it says nothing about demand. So payments from wallets we own are labeled wherever the log can tell.
                  {withOthers.length > 0 && ` Other people paid on ${withOthers.map((t) => `${t.name} (${(t.external ?? 0).toLocaleString('en-US')})`).join(' and ')}.`}
                </p>
                <p>
                  Each log is counted on its own and never added to another, because one figure across all of them describes none. A log keeps its newest rows, so a full log shows those rows and not an all-time total.
                </p>
                <p>
                  Every network&apos;s page opens with a list of what it does not prove: what is a testnet, what has no identity registry, which payments were between wallets we both own. A test fails our build when one of those lists is empty.
                </p>
              </div>
            </div>
          </InkBlock>
        </SectionShell>

        <SectionShell id="newest">
          <DisplayHeading>The newest payment on each network.</DisplayHeading>
          <Lede className="mb-8 mt-4">Read from the logs a moment ago. Open the transaction to see it on the chain.</Lede>
          {latest.length > 0 ? <NewestList rows={latest} /> : <p className="border-y border-foreground/15 py-6 text-[17px] text-foreground/75">{silent ? 'The settlement logs gave no answer just now. This page asks again every minute.' : 'Settlement logs: checking live sources.'}</p>}
        </SectionShell>

        <SectionShell id="pages" className="pt-0 sm:pt-0">
          <DisplayHeading>What is on each page.</DisplayHeading>
          <Lede className="mb-8 mt-4">The transactions, the contracts and the limits we publish for each network. Its own page reads the agent and the contracts again from the chain while you watch.</Lede>
          {rails ? (
            <Folds>
              {rails.map((rail) => (
                <Fold
                  key={rail.slug}
                  title={
                    <span className="flex items-center gap-4">
                      {rail.networks[0] && <ChainLogo id={rail.networks[0].chain as Tower['chain']} size={40} />}
                      {rail.title}
                    </span>
                  }
                  aside={rail.totals.artifacts > 0 ? plural(rail.totals.artifacts, 'transaction', 'transactions') : undefined}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    {rail.networks.map((n) => (
                      <Chip key={n.chain} tone={n.testnet ? 'warn' : 'muted'}>
                        {n.testnet && !/testnet/i.test(n.name) ? `${n.name}, testnet` : n.name}
                      </Chip>
                    ))}
                    {!rail.mainnet && <Chip tone="warn">testnet only</Chip>}
                  </div>
                  {rail.lede && <p className="mt-4">{rail.lede}</p>}
                  <p className="mt-4">
                    {rail.totals.artifacts + rail.totals.contracts + rail.totals.caveats > 0
                      ? `${plural(rail.totals.artifacts, 'transaction', 'transactions')}, ${plural(rail.totals.contracts, 'contract', 'contracts')} and ${plural(rail.totals.caveats, 'limit', 'limits')} in our own ledger.`
                      : 'Counts load with the ledger.'}
                    {rail.networks.some((n) => n.agentTokenId) &&
                      ` Our agent there: ${rail.networks
                        .filter((n) => n.agentTokenId)
                        .map((n) => `#${n.agentTokenId} on ${n.name}`)
                        .join(', ')}.`}
                  </p>
                  <p className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2">
                    <Link to={`/proof/${rail.slug}`} className={linkClass}>
                      Open the {rail.title} page
                    </Link>
                    {rail.slug === 'celo' && (
                      <Link to="/celo-proof" className={linkClass}>
                        Every Celo payment
                      </Link>
                    )}
                  </p>
                </Fold>
              ))}
            </Folds>
          ) : (
            <p className="border-y border-foreground/15 py-6 text-[17px] text-foreground/75">The list loads with the rail index.</p>
          )}
          {uncovered.length > 0 && (
            <Notice className="mt-8" title="Live, with no page yet">
              {uncovered.map((c) => `${c.name} (${c.caip2})`).join(', ')}: live in the registry, with no proof published on this site yet.
            </Notice>
          )}
        </SectionShell>

        <LiveProof />

        <SectionShell id="logs" className="pt-0 sm:pt-0">
          <DisplayHeading>How it is counted.</DisplayHeading>
          <Folds className="mt-8">
            <Fold title="What a payment has to pass before it counts" aside={plural(SETTLEMENT_LOGS.length, 'log', 'logs')}>
              <p>
                Mainnets we run on where a payment has actually cleared: {settledMainnets.map(chainName).join(', ') || (read.length === 0 ? 'reading' : 'none yet')}.
              </p>
              <ul className="mt-3">
                {SETTLEMENT_LOGS.map((spec) => (
                  <LogTile key={spec.key} spec={spec} result={logs[spec.key]} />
                ))}
              </ul>
            </Fold>
            {split && (
              <Fold title="Circle Gateway and our facilitator, by network">
                <NetworkSplitTable split={split} />
              </Fold>
            )}
          </Folds>
          <div className="mt-6 max-w-[70ch] space-y-3">
            {season && (
              <p className="text-[15px] leading-relaxed text-foreground/75">
                The Arc Mainnet rows in the facilitator and Gateway logs include the {season.programName ?? 'Arc Acceleration Season'} checks the season endpoint counts from the same two logs: {season.internalChecks ?? 'an unknown number of'} internal and{' '}
                {season.externalChecks ?? 'an unknown number of'} external as of {season.asOf ? season.asOf.slice(0, 10) : 'this read'}.{' '}
                <Link to={season.evidenceHref} className={linkClass}>
                  Progress against each measure is on the Arc page
                </Link>
                .
              </p>
            )}
            <LogsReadLine readAt={logsReadAt} answered={read.length} total={SETTLEMENT_LOGS.length} />
            <p className="text-[15px]">
              <Link to="/architecture" className={linkClass}>
                How the rails are built
              </Link>
            </p>
          </div>
        </SectionShell>
      </main>
      <SiteFooter call={{ title: 'Check an address before you pay it.', to: '/check', label: 'Check it', second: { href: '/explorer', label: 'Look up any agent' } }} />
    </ThemeScope>
  )
}
