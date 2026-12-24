import '../styles/proof.css'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import ChainLogo from '../components/app/ChainLogo'
import Skyline, { type SkyView } from '../components/proof/Skyline'
import { Chip, ForDevelopers, Net, OutLink, Stop, Waiting, linkClass, tapRow } from '../components/proof/parts'
import { mergeNewest, newestOf, type Newest, type RawDoc } from '../components/proof/newest'
import { towersOf, type Tower } from '../components/proof/sky'
import { HERE, bought, networkName, plural, since } from '../components/proof/words'
import LiveProof from '../components/sections/LiveProof'
import SettlementTicker from '../components/sections/SettlementTicker'
import SiteFooter from '../components/sections/SiteFooter'
import { Band, BandHead, nth } from '../components/site/Band'
import { Fold, Folds } from '../components/site/Fold'
import { Notice } from '../components/site/Notice'
import PageStage from '../components/site/PageStage'
import { LogTile, LogsReadLine } from '../components/stats/LogTile'
import { NetworkSplitTable } from '../components/stats/NetworkSplitTable'
import ThemeScope from '../components/ThemeScope'
import { Button } from '../components/ui/button'
import { DisplayHeading, Lede } from '../components/ui/display'
import { apiFetch } from '../lib/api'
import { ArrowRight } from 'lucide-react'
import { CHAINS } from '../lib/chains'
import { ago } from '../lib/format'
import { usePageMeta } from '../lib/head'
import { TWO_TRIES, isList, isNum, isObj, isStr, maybe, readShape, useSteadyRead } from '../lib/shape'
import { cn } from '../lib/utils'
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
 * The page answers three questions in order, each on a floor of its own: how much was paid and
 * where (the skyline), whose money it was, and what is newest. Then it leads to each network's own
 * page. How each log counts and what each network's ledger holds is for developers, and stands in
 * the one part made for them.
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
/** How long the two figures over all lists wait for a slow one. */
const PATIENCE_MS = 6_000

const isRails = (v: unknown) =>
  isObj(v) &&
  isList(v.rails, (r) => isObj(r) && isStr(r.slug) && maybe(r.chains, (c) => isList(c, isStr)) && maybe(r.networks, (n) => isList(n)) && maybe(r.totals, isObj))

/** A settlement log names its total in one of four ways (lib/settlement-logs.ts). A body with none of them is not a log, and must not be counted as zero. */
const isLog = (v: unknown): v is RawDoc =>
  isObj(v) && (isNum(v.totalSettlements) || isNum(v.credited) || isObj(v.byNetwork) || (isObj(v.realOnchainRevenue) && isNum(v.realOnchainRevenue.totalSettlements)))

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
        {/* As high while it waits as with its number, so the stage does not grow. */}
        <span className="flex min-h-[1lh] items-center text-title font-semibold tabular-nums">
          {value === null ? <span aria-label="Loading" className="block h-[0.8em] w-[2.2ch] animate-pulse rounded-md bg-current opacity-15 motion-reduce:animate-none" /> : value}
        </span>
        <span aria-hidden="true" className="mt-1.5 block max-w-[17ch] text-small leading-snug text-foreground/80">
          {children}
        </span>
      </dd>
    </div>
  )
}

const WHO = {
  own: 'From our own wallet',
  retired: 'From an address we gave up',
  other: 'From someone else',
} as const

const who = (r: Newest) => (r.payer ? WHO[r.payer] : 'Who paid is not recorded')

/** The newest payment of each network, one row each: network, amount, whose, receipt. */
function NewestList({ rows }: { rows: readonly Newest[] }) {
  return (
    <ul className="border-t border-border">
      {rows.map((r, i) => (
        <li key={r.chain} className="proof-row rise grid min-h-[88px] grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-4 lg:grid-cols-12 lg:gap-x-[var(--gap)] lg:py-3" style={nth(i)}>
          <span className="flex items-center gap-4 max-lg:contents lg:col-span-4">
            <ChainLogo id={r.chain} size={44} className="ring-1 ring-border" />
            <span className="min-w-0 text-sub font-semibold leading-tight">
              <Net name={r.name} />
              <span className="mt-0.5 block text-small font-normal text-foreground/75">
                {ago(r.ts)}
              </span>
            </span>
          </span>
          <span className="col-span-2 col-start-2 text-small lg:col-span-3 lg:col-start-auto">
            <span className="font-medium tabular-nums lg:block lg:text-body lg:leading-snug">{r.amount}</span>
            <span className="text-foreground/75">
              {' '}
              for {bought(r.tool)}
              <span className="lg:hidden">, {who(r).toLowerCase()}</span>
            </span>
          </span>
          <span className="hidden text-small text-foreground/75 lg:col-span-3 lg:block">{who(r)}</span>
          <span className="col-start-3 row-start-1 text-small lg:col-span-2 lg:col-start-auto lg:row-start-auto lg:text-right">
            {r.href ? (
              <OutLink href={r.href} mono={false} className={tapRow}>
                Receipt
              </OutLink>
            ) : (
              <span className="text-foreground/75">Receipt to follow</span>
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
    <div className="proof-scroll" tabIndex={0} role="region" aria-label="Payments by network">
      <table className="w-full text-left text-small leading-snug sm:min-w-[33rem]">
        <caption className="sr-only">Payments by network, our own apart from everyone else&apos;s</caption>
        <thead className="border-b border-border text-foreground/75">
          <tr>
            <th scope="col" className="py-2.5 pr-3 font-medium">Network</th>
            {[
              ['All', 'Payments'],
              ['Ours', 'From our own wallets'],
              ['Others', 'From others'],
            ].map(([short, long]) => (
              <th key={long} scope="col" className="py-2.5 pl-3 text-right font-medium sm:pl-6">
                <span className="sm:hidden">{short}</span>
                <span className="max-sm:hidden">{long}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border tabular-nums">
          {towers.map((t) => (
            <tr key={t.chain}>
              <th scope="row" className="py-3 pr-3 font-semibold text-foreground">
                {t.page ? (
                  <Link to={`/proof/${t.page}`} className="underline decoration-foreground/30 underline-offset-4 hover:decoration-current">
                    <Net name={t.name} />
                  </Link>
                ) : (
                  <Net name={t.name} />
                )}
                {t.cappedAt && <span className="block font-normal text-foreground/75">newest {t.cappedAt.toLocaleString('en-US')} its list keeps</span>}
                {t.partial && <span className="block font-normal text-warn">one of its two lists did not answer</span>}
              </th>
              <td className="py-3 pl-3 text-right font-semibold text-foreground sm:pl-6">{cell(t, t.count)}</td>
              <td className="py-3 pl-3 text-right sm:pl-6">{cell(t, t.external === null ? null : t.count - t.external)}</td>
              <td className="py-3 pl-3 text-right sm:pl-6">{cell(t, t.external)}</td>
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
  /** Every list has answered or failed, or the slow ones have had their time. */
  const [allRead, setAllRead] = useState(false)
  const [view, setView] = useState<SkyView>('all')

  usePageMeta({
    title: 'Real payments, with receipts | A-Identity',
    description:
      'Real payments, network by network: how many, whose money it was, and receipts anyone can open. Most of them are our own, and we say which.',
    canonical: 'https://a-identity.xyz/proof',
  })

  const read = useCallback((live: () => boolean) => {
    const index = readShape<{ rails: Partial<Rail>[]; settlementsByNetwork?: unknown }>('/api/proof/rails', isRails)
      .then((data) => {
        if (!live()) return
        setRails(normalize(data.rails))
        // Like the logs: a refresh that loses a log keeps the last split that had them all.
        setSplit((prev) => keepLastGoodSplit(prev, readNetworkSplit(data.settlementsByNetwork)))
        setRailsAsked(true)
        setFailure(false)
      })
      .catch(() => {
        if (!live()) return
        setRailsAsked(true)
        setFailure(true)
      })
    // The rows are in the same document as the count, so the newest payments are read off a copy
    // of it and nothing is asked for twice. A body that is no log counts as no answer.
    const whole = async (res: Response, path?: string) => {
      if (!res.ok) return res
      const doc: unknown = await res.clone().json()
      if (!isLog(doc)) throw new Error('The answer is not a log')
      if (path && live()) setNewest((prev) => ({ ...prev, [path]: newestOf(doc) }))
      return res
    }
    // Every log, through the shared spec, each landing on its own. A refresh that fails
    // keeps the last good read; only a log never read says so.
    const lists = fetchSettlementLogs({
      backend: async (path) => whole(await apiFetch(path, TWO_TRIES), path),
      fetcher: async (url) => whole(await fetch(url, { signal: AbortSignal.timeout(12_000) })),
      onEach: (result) => {
        if (!live()) return
        setLogs((prev) => {
          const last = prev[result.spec.key]
          if (result.status === 'failed' && last?.status === 'ok') return prev
          return { ...prev, [result.spec.key]: result }
        })
        setLogsReadAt(result.readAt)
      },
    }).then(() => {
      if (live()) setAllRead(true)
    })
    // The season document counts Arc Mainnet checks from the same two logs; shown only
    // when it was actually read, never from a copy.
    const counted = fetchSeason((path) => apiFetch(path, TWO_TRIES)).then((s) => {
      if (live() && s && (s.internalChecks !== null || s.externalChecks !== null)) setSeason(s)
    })
    return Promise.all([index, lists, counted])
  }, [])
  const load = useSteadyRead(read, REFRESH_MS)

  useEffect(() => {
    const enough = window.setTimeout(() => setAllRead(true), PATIENCE_MS)
    return () => window.clearTimeout(enough)
  }, [])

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
  const answered = okReads(logs)
  /** Every list has answered or failed: from here on nothing is still on its way. */
  const asked = SETTLEMENT_LOGS.every((s) => logs[s.key] !== undefined)
  const settledMainnets = [
    ...new Set(answered.flatMap((l) => l.networks).filter((caip) => CHAINS.some((c) => c.caip2 === caip && !c.testnet))),
  ]
  const towers = useMemo(() => towersOf({ logs, split, railsAsked, pages: rails }), [logs, split, railsAsked, rails])
  const latest = useMemo(() => mergeNewest(Object.values(newest)), [newest])
  const newestSaid = latest.length > 0 ? since(ago(latest[0].ts), 'the newest payment') : null
  // Every network was asked and none answered: the words for it, where a number would stand.
  const silent = towers.every((t) => t.state === 'none') ? 'No answer' : null
  const known = towers.filter((t) => t.state === 'ok' && t.external !== null)
  const mostlyOurs = known.length > 0 && known.filter((t) => t.count - (t.external ?? 0) > (t.external ?? 0)).length > known.length / 2
  const withOthers = known.filter((t) => (t.external ?? 0) > 0)

  return (
    <ThemeScope className="min-h-screen">
      <main className="proof-page">
        <PageStage tone="ink" title="Real payments, with receipts." lede="How many payments there are on each network, whose money it was, and a receipt you can open." prop={{ object: 'record' }}>
          <dl className="grid max-w-[560px] grid-cols-3 gap-x-5 sm:gap-x-8">
            {/* Two figures over all lists. From one or two of them they would be wrong, so they wait;
                the third counts up in the open and says how many lists they rest on. */}
            <LiveFact value={!allRead ? null : settledMainnets.length > 0 || towers.some((t) => t.state === 'ok') ? settledMainnets.length : silent ?? (asked ? 'Not known' : null)}>networks with payments</LiveFact>
            <LiveFact value={!allRead ? null : newestSaid ? newestSaid.value : (silent ?? (asked ? 'Not known' : null))}>{(allRead && newestSaid?.label) || 'newest payment'}</LiveFact>
            <LiveFact value={answered.length === 0 && !asked ? null : `${answered.length} of ${SETTLEMENT_LOGS.length}`}>payment lists read just now</LiveFact>
          </dl>
        </PageStage>

        <Band id="skyline" tone="lilac" size="tight">
          <Skyline
            towers={towers}
            view={view}
            onView={setView}
            newest={latest}
            asked={asked}
            who={who}
            title={<DisplayHeading>Taller means more payments.</DisplayHeading>}
            text={<Lede className="mt-3">Press a block to see whose payments they were.</Lede>}
          />

          {failure && !rails && (
            <Notice
              className="mt-8"
              action={
                <Button variant="secondary" onClick={load}>
                  Try again
                </Button>
              }
            >
              The numbers on this page are read live from our service, and it gave no full answer just now. This page asks
              again every minute, or press the button to ask now.
            </Notice>
          )}
        </Band>

        <Stop
          id="whose"
          tone="white"
          title={mostlyOurs ? 'Most of these payments are our own.' : 'We say which payments are our own.'}
          aside={
            <Button asChild variant="secondary">
              <a href="#skyline" onClick={() => setView('others')}>
                See it without ours
              </a>
            </Button>
          }
        >
          <p className="rise text-lead">
            We paid ourselves to show that paying works on each network. The money moved, and that is all it proves: it says nothing about demand. So we mark every payment from a wallet we own, wherever our list can tell.
            {withOthers.length > 0 && ` Other people paid on ${withOthers.map((t) => `${networkName(t.name)} (${(t.external ?? 0).toLocaleString('en-US')})`).join(' and ')}.`}
          </p>
          <div className="mt-8 grid gap-x-[var(--gap)] gap-y-5 text-body text-foreground/80 sm:grid-cols-2">
            <p className="rise">
              Each network is counted on its own. We never add them up, because one figure for all of them would describe none. A list that is full keeps its newest payments, so its number is not an all-time total.
            </p>
            <p className="rise" style={nth(1)}>
              Every network&apos;s page opens with what it does not prove: what is only test money, what is not audited, which payments went from one wallet of ours to another. We cannot publish a page while that list is empty.
            </p>
          </div>
          <Folds className="mt-10">
            <Fold size="sm" title="The same numbers as a table" className="[&>div]:max-w-none [&>div]:pr-0">
              <TowerTable towers={towers} />
            </Fold>
          </Folds>
        </Stop>

        <Band id="newest" tone="ink">
          <BandHead title="The newest payment on each network." lede={`${latest.length > 0 ? 'Read a moment ago. ' : ''}A receipt opens on the network's own public record, which we do not run.`} />
          {latest.length > 0 ? <NewestList rows={latest} /> : <Waiting>{silent || asked ? 'The lists of payments gave no answer just now. This page asks again every minute.' : 'The payments are read live. One moment.'}</Waiting>}
        </Band>

        <Stop id="pages" title="Open one network." text={<p>Its limits, its latest payments, whose money it was, and a receipt for each.</p>}>
          <ul className="border-t border-border">
            {(rails ? rails.map((r) => r.slug) : Object.keys(HERE)).map((slug, i) => {
              const here = HERE[slug]
              const rail = rails?.find((r) => r.slug === slug)
              return (
                <li key={slug} className="proof-row rise" style={nth(Math.min(i, 5))}>
                  <Link to={`/proof/${slug}`} className="group grid min-h-[104px] grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-card py-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:gap-x-6">
                    {here ? <ChainLogo id={here.chain} size={44} /> : <span aria-hidden="true" />}
                    <span className="min-w-0">
                      <span className="block text-sub font-semibold leading-tight">
                        <Net name={here?.name ?? rail?.title ?? slug} />
                      </span>
                      {here && <span className="mt-1 block max-w-[62ch] text-small text-foreground/80">{here.runs}</span>}
                    </span>
                    <ArrowRight size={20} aria-hidden="true" className="transition-transform duration-200 ease-[var(--ease-enter)] group-hover:translate-x-1 motion-reduce:transition-none" />
                  </Link>
                </li>
              )
            })}
          </ul>
          <p className="mt-6">
            <Link to="/celo-proof" className={cn(linkClass, tapRow)}>
              See the payments on Celo, one by one
            </Link>
          </p>
          {uncovered.length > 0 && (
            <Notice className="mt-8" title="In use, with no page yet">
              {uncovered.map((c) => networkName(c.name)).join(', ')}: we work there, and we have not published its payments on this site yet.
            </Notice>
          )}
        </Stop>

        <LiveProof />

        <ForDevelopers id="logs" aside="How it is counted" before={<SettlementTicker />}>
          {asked && answered.length === 0 ? (
            <p className="text-small leading-relaxed text-foreground/75">The settlement logs gave no answer just now. This page asks again every minute.</p>
          ) : (
            <LogsReadLine readAt={logsReadAt} answered={answered.length} total={SETTLEMENT_LOGS.length} />
          )}
          <p className="mt-2">
            <Link to="/architecture" className={linkClass}>
              How the rails are built
            </Link>
          </p>
          <Folds className="mt-6">
            <Fold size="sm" title="What a payment has to pass before it counts" aside={plural(SETTLEMENT_LOGS.length, 'log', 'logs')} className="[&>div]:max-w-none">
              <p>
                Mainnets we run on where a payment has actually cleared: {settledMainnets.map(chainName).join(', ') || (answered.length > 0 ? 'none yet' : asked ? 'no answer just now' : 'reading')}.
              </p>
              <ul className="mt-3">
                {SETTLEMENT_LOGS.map((spec) => (
                  <LogTile key={spec.key} spec={spec} result={logs[spec.key]} />
                ))}
              </ul>
            </Fold>
            {split && (
              <Fold size="sm" title="Circle Gateway and our facilitator, by network" className="[&>div]:max-w-none [&>div]:pr-0">
                <NetworkSplitTable split={split} />
              </Fold>
            )}
            <Fold size="sm" title="What our ledger holds for each network" className="[&>div]:max-w-none">
              {rails ? (
                <ul>
                  {rails.map((rail) => (
                    <li key={rail.slug} className="border-b border-border py-5 last:border-0">
                      <h3 className="mb-3 text-body font-semibold text-foreground">{rail.title}</h3>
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
                    </li>
                  ))}
                </ul>
              ) : failure ? (
                <p>The rail index gave no answer just now. This page asks again every minute.</p>
              ) : (
                <p>The rail index on this page loads live from GET /api/proof/rails and the settlement logs, and it has not loaded yet.</p>
              )}
              {uncovered.length > 0 && (
                <p className="mt-4">
                  {uncovered.map((c) => `${c.name} (${c.caip2})`).join(', ')}: live in the registry, with no proof published on this site yet.
                </p>
              )}
            </Fold>
          </Folds>
          {season && (
            <p className="mt-6 max-w-[70ch] text-small text-foreground/75">
              The Arc Mainnet rows in the facilitator and Gateway logs include the {season.programName ?? 'Arc Acceleration Season'} checks the season endpoint counts from the same two logs: {season.internalChecks ?? 'an unknown number of'} internal and{' '}
              {season.externalChecks ?? 'an unknown number of'} external as of {season.asOf ? season.asOf.slice(0, 10) : 'this read'}.{' '}
              <Link to={season.evidenceHref} className={linkClass}>
                Progress against each measure is on the Arc page
              </Link>
              .
            </p>
          )}
        </ForDevelopers>
      </main>
      <SiteFooter call={{ title: 'Know who gets the money before you pay.', to: '/contact', label: 'Talk to us', second: { href: '/how-it-works', label: 'See how it works' } }} />
    </ThemeScope>
  )
}
