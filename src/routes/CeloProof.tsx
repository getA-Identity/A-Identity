import '../styles/proof.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import ChainLogo from '../components/app/ChainLogo'
import { Chip, Fact, InkBlock, OutLink, Stop, TrioBlock, linkClass, tapRow } from '../components/proof/parts'
import SiteFooter from '../components/sections/SiteFooter'
import { Fold, Folds } from '../components/site/Fold'
import { Notice } from '../components/site/Notice'
import PageStage from '../components/site/PageStage'
import SiteHeader from '../components/site/SiteHeader'
import StopsNav, { type PageStop } from '../components/site/StopsNav'
import ThemeScope from '../components/ThemeScope'
import { Button } from '../components/ui/button'
import { DisplayHeading } from '../components/ui/display'
import { SectionShell } from '../components/ui/section'
import { apiFetch } from '../lib/api'
import { CHAIN_BY_ID } from '../lib/chains'
import { ago, short } from '../lib/format'
import { usePageMeta } from '../lib/head'
import { BACKEND_UNREACHABLE } from '../lib/mcpBase'

/**
 * /celo-proof: the Celo settlement log, verbatim, for judges who verify before they trust.
 *
 * Every value on this page is GET /api/celo/proof and GET /api/celo/status verbatim: the
 * x402 settlement log the backend keeps for its Celo rail, plus the configuration that
 * rail is actually running with. Nothing is projected, padded or invented. When nothing
 * has settled yet the counters show real zeros, and when the rail is not configured the
 * page says so and shows the backend's own reason instead of pretending.
 *
 * Internal and test traffic is not filtered out, it is labeled: rows the backend flags
 * as internal render with a visible badge, because a proof page that quietly hides its
 * own traffic is not a proof page. Judges doing manual sybil review are the audience.
 *
 * The page opens with three numbers on the rail, then whose money it was, on ink and at full
 * width, then the log: ten rows in the open and the rest behind one line.
 *
 * While loading the numbers show placeholders. Fetches go through apiFetch, which retries a
 * sleeping free-tier backend through its cold start with wake pings, so the first
 * snapshot is usually only delayed; if nothing ever arrives the page says so instead of
 * inventing numbers. A sequence guard drops late responses from older polls, so a slow
 * retried fetch can never overwrite a newer snapshot.
 */

type CeloStatus = {
  configured: boolean
  network?: string
  payTo?: string
  facilitator?: string
  reason?: string
  registry?: string
  resolver?: string
}

type CeloSettlement = {
  ts: string | number
  tool: string
  amountUsd: number
  payer?: string
  /** The settlement transaction the facilitator returned, when it returned one. */
  tx?: string
  internal?: boolean
}

type CeloProofData = {
  network?: string
  payTo?: string
  /** Where payments went before the current pay-to, newest first; an older backend omits it. */
  previousPayTo?: { address: string; until: string; note?: string }[]
  configured: boolean
  totalSettlements: number
  totalUsd: number
  /** Optional: an older backend that predates the split simply omits these. */
  internalSettlements?: number
  externalSettlements?: number
  internalUsd?: number
  externalUsd?: number
  /** The backend sends { count, usd } per tool; a bare count is the older shape. Reading the
   *  object as a number is what printed NaN on every chip here. */
  byTool: Record<string, number | { count: number; usd: number }>
  recent: CeloSettlement[]
}

const REFRESH_MS = 60_000
/** Derived from the generated registry mirror, never typed: the registry owns the host. */
const CELO_EXPLORER = CHAIN_BY_ID.celo.explorer
const toolCount = (v: number | { count: number }) => (typeof v === 'number' ? v : v.count)

const nf = new Intl.NumberFormat('en-US')
const usd = (n: number, maxFrac = 6) =>
  `$${n.toLocaleString('en-US', { maximumFractionDigits: maxFrac })}`

/** Normalize a backend timestamp (ISO string, epoch seconds or epoch ms) into a Date. */
const toDate = (ts: string | number) =>
  new Date(typeof ts === 'number' ? (ts < 1e12 ? ts * 1000 : ts) : ts)

async function getJson<T>(path: string): Promise<T> {
  const res = await apiFetch(path)
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
  return (await res.json()) as T
}

/** An address that opens on the Celo explorer, because "you can open it" is the whole page. */
function AddrLink({ addr }: { addr: string }) {
  if (!CELO_EXPLORER) return <span className="break-all font-mono">{addr}</span>
  return <OutLink href={`${CELO_EXPLORER}/address/${addr}`}>{addr}</OutLink>
}

const isAddress = (v: string) => /^0x[0-9a-fA-F]{40}$/.test(v)

/** Rows shown before the rest of the log opens. */
const FIRST_ROWS = 10

const STOPS: PageStop[] = [
  { id: 'whose', label: 'Whose money' },
  { id: 'log', label: 'The log' },
  { id: 'rail', label: 'Where it is paid' },
  { id: 'elsewhere', label: 'Check it elsewhere' },
]

/** The rows of the log. Our own rows say so in words: labeled, not hidden. */
function LogRows({ rows }: { rows: CeloSettlement[] }) {
  return (
    <ul>
      {rows.map((r, i) => {
        const d = toDate(r.ts)
        const valid = !Number.isNaN(d.getTime())
        return (
          <li key={`${r.tx ?? r.ts}-${i}`} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 border-b border-foreground/15 py-4">
            <span className="min-w-0">
              <span className="text-[17px] font-semibold tabular-nums text-foreground">{usd(r.amountUsd ?? 0)}</span>
              <span className="block text-[15px] text-foreground/75" title={valid ? d.toLocaleString('en-US') : undefined}>
                for {r.tool}
                {valid ? `, ${ago(d.toISOString())}` : ''}
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[15px] text-foreground/75">
              {r.internal && <Chip tone="warn">internal</Chip>}
              {r.payer && (
                <span>
                  from <span className="font-mono">{short(r.payer, 4)}</span>
                </span>
              )}
              {r.tx && CELO_EXPLORER ? (
                <OutLink href={`${CELO_EXPLORER}/tx/${r.tx}`} className={tapRow}>{short(r.tx, 4)}</OutLink>
              ) : r.tx ? (
                <span className="font-mono">{short(r.tx, 4)}</span>
              ) : (
                'no transaction recorded'
              )}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

export default function CeloProof() {
  usePageMeta({
    title: 'Celo settlement proof, live and verifiable | A-Identity',
    description:
      'Live x402 settlement proof on Celo: totals, per-tool breakdown and recent settlements, with internal traffic labeled instead of hidden. Read verbatim from the public API; every number is verifiable on-chain.',
    canonical: 'https://a-identity.xyz/celo-proof',
  })

  const [status, setStatus] = useState<CeloStatus | null>(null)
  const [proof, setProof] = useState<CeloProofData | null>(null)
  // 'missing' means the backend answered but these endpoints are not deployed yet, which
  // deserves honest copy of its own rather than a generic "unreachable".
  const [failure, setFailure] = useState<null | 'unreachable' | 'missing'>(null)
  const [checkedAt, setCheckedAt] = useState<number | null>(null)
  // Read in an effect, never while rendering: the saved page carries no clock.
  const [now, setNow] = useState(0)
  // Stale-response guard, same idiom as /proof: every load() takes the next ticket and
  // only the newest ticket may touch state. apiFetch can spend over a minute retrying
  // through a cold start, longer than the 60s poll, so a slow old fetch must never
  // clobber a newer poll's result; unmount bumps the ticket so nothing applies after
  // cleanup either.
  const loadSeq = useRef(0)

  const load = useCallback(() => {
    const seq = loadSeq.current + 1
    loadSeq.current = seq
    getJson<CeloProofData>('/api/celo/proof')
      .then((data) => {
        if (seq !== loadSeq.current) return
        setProof(data)
        setFailure(null)
        setCheckedAt(Date.now())
      })
      .catch((e: unknown) => {
        if (seq !== loadSeq.current) return
        // Keep the last good snapshot if there is one; the freshness caption stays
        // honest about how old it is. Only a page that never loaded shows the note.
        const code = (e as { status?: number }).status
        setFailure(code === 404 || code === 501 ? 'missing' : 'unreachable')
      })
    getJson<CeloStatus>('/api/celo/status')
      .then((data) => {
        if (seq !== loadSeq.current) return
        setStatus(data)
      })
      .catch(() => {
        // The proof fetch owns the failure state; status just stays unknown.
      })
  }, [])

  useEffect(() => {
    load()
    const id = window.setInterval(load, REFRESH_MS)
    return () => {
      window.clearInterval(id)
      loadSeq.current += 1
    }
  }, [load])

  // The freshness caption ("checked Ns ago") needs a clock tick, not a data change.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 5000)
    return () => window.clearInterval(id)
  }, [])

  const st = status
  const p = proof
  const byTool = p ? Object.entries(p.byTool ?? {}) : []
  const recent = p && Array.isArray(p.recent) ? p.recent : []

  const split = p && typeof p.internalSettlements === 'number' ? { own: p.internalSettlements, others: p.externalSettlements ?? 0 } : null
  const ownShare = split && split.own + split.others > 0 ? split.own / (split.own + split.others) : 0
  const noAnswer = !p && failure ? 'No answer' : null
  const waiting = <p className="border-y border-foreground/15 py-6 text-[17px] text-foreground/75">{noAnswer ? 'The settlement log gave no answer just now. This page asks again every minute.' : 'This loads live from the settlement log.'}</p>

  return (
    <ThemeScope className="min-h-screen">
      <SiteHeader />
      <main>
        <PageStage
          title="Celo payments, one by one."
          lede="The live x402 settlement log for our Celo rail, as the backend keeps it. Our own traffic is labeled, not hidden, and a zero is a real zero."
          above={
            <Link to="/proof" className="-ml-2 inline-flex min-h-11 items-center gap-2 rounded-full px-2 text-[15px] text-foreground/75 transition-colors duration-150 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
              <ArrowLeft size={17} aria-hidden="true" />
              Every network
            </Link>
          }
          coin={false}
          prop={{
            node: (
              <div className="trio">
                <TrioBlock tone="ink" value={p ? nf.format(p.totalSettlements ?? 0) : noAnswer} foot={<ChainLogo id="celo" size={44} />}>
                  payments settled
                  {split ? `: ${nf.format(split.own)} from our own wallets, ${nf.format(split.others)} from other wallets` : ''}
                </TrioBlock>
                <TrioBlock tone="card" value={p ? usd(p.totalUsd ?? 0) : noAnswer}>
                  paid through x402 on Celo
                </TrioBlock>
                <TrioBlock tone="card" value={p ? nf.format(byTool.length) : noAnswer}>
                  tools paid for
                </TrioBlock>
              </div>
            ),
          }}
        />
        <StopsNav stops={STOPS} />

        {/* Shown only when no snapshot has ever arrived: a failed refresh keeps the last good read. */}
        {failure && !proof && (
          <div className="mx-auto max-w-[1224px] px-5 pt-10 sm:px-8">
            <Notice
              role="status"
              action={
                <Button variant="secondary" onClick={load}>
                  Try again
                </Button>
              }
            >
              {failure === 'missing'
                ? 'The backend is up, but its Celo endpoints have not shipped yet. This page starts reading them the moment they deploy; nothing on it is faked in the meantime.'
                : BACKEND_UNREACHABLE}
            </Notice>
          </div>
        )}

        {/* The headline number without this block would read as demand it is not. The split comes
            from the backend, which names our own buyer wallets. */}
        <SectionShell id="whose" className="pt-12 sm:pt-16">
          <InkBlock>
            <div className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)]">
              <DisplayHeading>{ownShare >= 0.9 ? 'Almost all of it is our own money.' : ownShare > 0.5 ? 'Most of it is our own money.' : 'Whose money this is.'}</DisplayHeading>
              <div>
                {split ? (
                  <dl className="border-t border-foreground/15">
                    <div className="grid items-baseline gap-x-6 gap-y-1 border-b border-foreground/15 py-5 sm:grid-cols-[7rem_minmax(0,1fr)]">
                      <dt className="text-[2.5rem] font-semibold leading-none tracking-[-0.04em]">{nf.format(split.own)}</dt>
                      <dd className="text-[17px] leading-relaxed text-foreground/85">
                        are internal: real on-chain payments from wallets of ours, run to exercise and demonstrate the rail, not
                        third-party demand.
                      </dd>
                    </div>
                    <div className="grid items-baseline gap-x-6 gap-y-1 border-b border-foreground/15 py-5 sm:grid-cols-[7rem_minmax(0,1fr)]">
                      <dt className="text-[2.5rem] font-semibold leading-none tracking-[-0.04em]">{nf.format(split.others)}</dt>
                      <dd className="text-[17px] leading-relaxed text-foreground/85">
                        came from a wallet that is not ours{typeof p?.externalUsd === 'number' ? `, ${usd(p.externalUsd)} in all` : ''}.
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="text-[17px] leading-relaxed text-foreground/85">
                    Real on-chain payments from our own wallets are in this log, and each one is labeled internal.
                    {p ? ' The backend did not split the total with this answer, so read the label on each row.' : ' The count of each loads live from the settlement log.'}
                  </p>
                )}
                <p className="mt-6 text-[17px] leading-relaxed text-foreground/85">They are labeled, not filtered out: the money moved either way.</p>
              </div>
            </div>
          </InkBlock>
        </SectionShell>

        <Stop
          id="log"
          title="The log, newest first."
          text={<p>Internal and test traffic is labeled. Each row links to its settlement transaction.</p>}
        >
          {p == null ? (
            waiting
          ) : recent.length === 0 ? (
            <p className="border-y border-foreground/15 py-6 text-[17px] text-foreground/75">
              No settlements yet. The first paid x402 call on Celo appears here within a minute of settling; until then this list
              stays honestly empty.
            </p>
          ) : (
            <>
              <div className="border-t border-foreground/15">
                <LogRows rows={recent.slice(0, FIRST_ROWS)} />
              </div>
              {recent.length > FIRST_ROWS && (
                <Fold size="sm" title={`Show ${nf.format(recent.length - FIRST_ROWS)} more`} className="[&>div]:max-w-none [&>div]:pr-0">
                  <LogRows rows={recent.slice(FIRST_ROWS)} />
                </Fold>
              )}
              {p.totalSettlements > recent.length && (
                <p className="mt-4 text-[15px] leading-relaxed text-foreground/75">
                  The backend sends its latest {nf.format(recent.length)} rows here; the totals count all {nf.format(p.totalSettlements)}.
                </p>
              )}
            </>
          )}
          <Folds className="mt-10">
            <Fold size="sm" title="By tool" aside={p && byTool.length > 0 ? String(byTool.length) : undefined}>
              {byTool.length > 0 ? (
                <dl>
                  {byTool.map(([tool, count]) => (
                    <Fact key={tool} label={<span className="font-mono">{tool}</span>}>
                      {nf.format(toolCount(count))} paid{typeof count === 'number' ? '' : `, ${usd(count.usd)}`}
                    </Fact>
                  ))}
                </dl>
              ) : (
                <p>No per-tool breakdown yet; it appears with the first settlement.</p>
              )}
            </Fold>
            <Fold size="sm" title="How it is counted">
              <p>
                Counted from the settlement log, never estimated. A zero here is a real zero; the first paid call moves it. A row
                recorded before a pay-to switch was paid to the earlier address below, with its end date; later rows to the
                current one.
              </p>
            </Fold>
          </Folds>
        </Stop>

        {/* The configuration the backend actually runs with, read live. */}
        <Stop
          id="rail"
          title="Where it is paid."
          text={<p>Read from GET /api/celo/status on every refresh; none of it is hardcoded into this page.</p>}
        >
          {!st ? (
            <p className="border-y border-foreground/15 py-6 text-[17px] text-foreground/75">This loads live from the backend.</p>
          ) : (
            <>
              {!st.configured && (
                <Notice tone="careful" title="Not configured yet." className="mb-6">
                  {st.reason ?? 'The backend has not been given its Celo settlement credentials.'} The counters hold their honest
                  zeros until the first real settlement; nothing is simulated to fill the gap.
                </Notice>
              )}
              <dl className="border-t border-foreground/15">
                <Fact label="State">{st.configured ? <Chip tone="ok">configured</Chip> : <Chip tone="warn">not configured yet</Chip>}</Fact>
                <Fact label="Network">{st.network ?? 'unknown'}</Fact>
                <Fact label="Pay-to address">{st.payTo ? <AddrLink addr={st.payTo} /> : 'not set'}</Fact>
                {p?.previousPayTo?.map((prev) => (
                  <Fact key={prev.address} label={`Pay-to until ${prev.until.slice(0, 16).replace('T', ' ')} UTC`}>
                    <AddrLink addr={prev.address} />
                    {prev.note && <span className="mt-1.5 block leading-relaxed text-warn">{prev.note}</span>}
                  </Fact>
                ))}
                <Fact label="Facilitator">{st.facilitator ?? 'not set'}</Fact>
                {typeof st.registry === 'string' && st.registry && <Fact label="Registry">{isAddress(st.registry) ? <AddrLink addr={st.registry} /> : st.registry}</Fact>}
                {typeof st.resolver === 'string' && st.resolver && <Fact label="Resolver">{isAddress(st.resolver) ? <AddrLink addr={st.resolver} /> : st.resolver}</Fact>}
              </dl>
            </>
          )}
        </Stop>

        <Stop id="elsewhere" title="Check us somewhere else." text={<p>The same transparency on our other rails; a proof that only lives on its own page is not much of a proof.</p>}>
          <ul className="border-t border-foreground/15 text-[17px]">
            <li className="border-b border-foreground/15 py-5">
              <OutLink href="https://a-identity-asp.onrender.com/proof" mono={false}>
                X Layer record
              </OutLink>
              <p className="mt-1.5 text-[15px] leading-relaxed text-foreground/75">The fixed record of our 120 x402 settlements on X Layer, each with its transaction hash.</p>
            </li>
            <li className="border-b border-foreground/15 py-5">
              <Link to="/explorer" className={linkClass}>
                Agent Trust Explorer
              </Link>
              <p className="mt-1.5 text-[15px] leading-relaxed text-foreground/75">Resolve any agent's on-chain identity, reputation and risk. No login, no mocks.</p>
            </li>
            <li className="border-b border-foreground/15 py-5">
              <OutLink href="https://github.com/getA-Identity/A-Identity" mono={false}>
                Source on GitHub
              </OutLink>
              <p className="mt-1.5 text-[15px] leading-relaxed text-foreground/75">Every line of this page and the backend it reads, in the open.</p>
            </li>
          </ul>
          {/* How fresh this read is, and where to make the same one. */}
          <p className="mt-8 text-[15px] leading-relaxed text-foreground/75">
            {checkedAt ? `Checked ${Math.max(0, Math.round((now - checkedAt) / 1000))}s ago. ` : 'Waiting for the first read from the backend. '}
            This page refreshes every 60 seconds from <OutLink href="https://a-identity.xyz/api/celo/proof">GET /api/celo/proof</OutLink> and{' '}
            <OutLink href="https://a-identity.xyz/api/celo/status">GET /api/celo/status</OutLink>, the same public endpoints anyone
            can call.
          </p>
        </Stop>
      </main>
      <SiteFooter call={{ title: 'Check an address before you pay it.', to: '/check', label: 'Check it', second: { href: '/proof', label: 'Every network' } }} />
    </ThemeScope>
  )
}
