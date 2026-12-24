import { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { ArrowUpRight, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import PageHeader from '../components/PageHeader'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import { DisplayHeading, Eyebrow, Lede } from '../components/ui/display'
import { SectionShell, SectionIntro, reveal } from '../components/ui/section'
import { Skeleton } from '../components/ui/skeleton'
import { apiFetch } from '../lib/api'
import { CHAINS } from '../lib/chains'
import { ago } from '../lib/format'
import { usePageMeta } from '../lib/head'
import { SETTLEMENT_LOGS, chainName, type LogKey } from '../lib/settlement-logs'

/**
 * /status: what answers right now, read while the page is open.
 *
 * Every value here is one live read of the backend made by this page, stamped with the time
 * it was read. Nothing is retried and nothing is remembered: a read that fails shows as
 * failed, and a value that was not read is never drawn as ok.
 *
 * Per rail the page asks three separate questions, because one answer does not imply the
 * others: does the rail's status endpoint answer (reachable), does an unpaid request to its
 * paywall answer HTTP 402 (selling), and when did its settlement log last record a settled
 * payment. The paywall question is a plain GET with no payment, so it pays nothing and
 * settles nothing.
 *
 * There is no uptime percentage on this page because we do not measure one. The record of
 * past checks is the public run history of two scheduled workflows, linked at the bottom.
 */

const REPO = 'https://github.com/getA-Identity/A-Identity'

/** A commit hash, so a backend that reports none is never turned into a link. */
const COMMIT = /^[0-9a-f]{7,40}$/

/** One read, no retry: a status page that retries until it works reports the retry, not the state. */
const READ = { retries: 0, timeoutMs: 12_000 } as const

type Read<T> =
  | { state: 'loading' }
  | { state: 'ok'; data: T; at: number }
  | { state: 'failed'; error: string; at: number }

const LOADING = { state: 'loading' } as const

async function readJson<T>(path: string): Promise<Read<T>> {
  try {
    const res = await apiFetch(path, READ)
    if (!res.ok) return { state: 'failed', error: `HTTP ${res.status}`, at: Date.now() }
    return { state: 'ok', data: (await res.json()) as T, at: Date.now() }
  } catch (e) {
    return { state: 'failed', error: e instanceof Error ? e.message : String(e), at: Date.now() }
  }
}

/** The HTTP status an unpaid GET drew. Any status is an answer; only a thrown fetch is a failure. */
async function probe(path: string): Promise<Read<number>> {
  try {
    const res = await apiFetch(path, READ)
    return { state: 'ok', data: res.status, at: Date.now() }
  } catch (e) {
    return { state: 'failed', error: e instanceof Error ? e.message : String(e), at: Date.now() }
  }
}

type Health = { status?: string; commit?: string; commitShort?: string; branch?: string; startedAt?: string; node?: string; version?: string }
type Guardrail = { enforcing?: boolean; checkedAt?: string }
type RailStatus = {
  configured?: boolean
  reason?: string
  network?: string
  networks?: { network?: string; configured?: boolean }[]
}
type RailProof = { recent?: { ts?: string; outcome?: string; network?: string }[] }
type Passkey = {
  network?: string
  realMoney?: boolean
  served?: boolean
  readiness?: { relay?: boolean; operator?: boolean; allSteps?: boolean; note?: string }
  checkedAt?: string
}

/** Where each rail answers. The log paths and labels are the shared spec's, so a rail has one name. */
const RAIL_ENDPOINTS: Partial<Record<LogKey, { status: string; paywall: string; page: string }>> = {
  stellar: { status: '/api/x402/stellar/status', paywall: '/api/x402/stellar/tools/verify_agent', page: '/proof/stellar' },
  facilitator: { status: '/api/facilitator/status', paywall: '/api/x402/tools/verify_agent', page: '/proof' },
  gateway: { status: '/api/x402/gateway/status', paywall: '/api/x402/gateway/tools/verify_agent', page: '/proof' },
  celo: { status: '/api/celo/status', paywall: '/api/celo/tools/verify_agent', page: '/celo-proof' },
  algorand: { status: '/api/x402/algorand/status', paywall: '/api/x402/algorand/tools/verify_agent', page: '/proof/algorand' },
}

const RAILS = SETTLEMENT_LOGS.flatMap((spec) => {
  const at = RAIL_ENDPOINTS[spec.key]
  return at && spec.path ? [{ key: spec.key, label: spec.label, log: spec.path, ...at }] : []
})

const STELLAR_NETWORKS = CHAINS.filter((c) => c.ecosystem === 'stellar')

type RailReads = { status: Read<RailStatus>; paywall: Read<number>; proof: Read<RailProof> }

/** Rows a log counts as paid. A log whose rows carry no outcome lists settled rows only. */
const SETTLED = new Set(['settled', 'completed', 'credited'])

function lastSettled(proof: RailProof): { ts: string; network?: string } | null {
  let best: { ts: string; network?: string } | null = null
  for (const r of proof.recent ?? []) {
    if (typeof r.ts !== 'string' || Number.isNaN(new Date(r.ts).getTime())) continue
    if (r.outcome !== undefined && !SETTLED.has(r.outcome)) continue
    if (!best || r.ts > best.ts) best = { ts: r.ts, network: r.network }
  }
  return best
}

const clock = (ms: number) => `${new Date(ms).toISOString().slice(11, 19)} UTC`
/** A time the backend reported. One that does not parse is shown as sent, never thrown on. */
const stamp = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

function Chip({ tone, children }: { tone: 'ok' | 'warn' | 'danger' | 'muted'; children: React.ReactNode }) {
  const cls =
    tone === 'ok'
      ? 'bg-ok/10 text-ok'
      : tone === 'warn'
        ? 'bg-warn/10 text-warn'
        : tone === 'danger'
          ? 'bg-danger/10 text-danger'
          : 'bg-foreground/[0.06] text-foreground/60'
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>{children}</span>
}

/** The line under a value: that it is live and when this page read it, or that the read failed. */
function ReadLine({ read }: { read: Read<unknown> }) {
  if (read.state === 'loading') return <span className="text-[11px] text-foreground/40">reading live</span>
  if (read.state === 'failed')
    return (
      <span className="text-[11px] text-danger">
        read failed at {clock(read.at)}: {read.error}
      </span>
    )
  return <span className="text-[11px] text-foreground/45">live, read {clock(read.at)}</span>
}

function Cell({ label, children, read }: { label: string; children: React.ReactNode; read: Read<unknown> }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[11px] uppercase tracking-wide text-foreground/45">{label}</span>
      <div className="flex min-h-[26px] flex-wrap items-center gap-2 text-sm text-foreground">
        {read.state === 'loading' ? <Skeleton className="h-5 w-24" /> : children}
      </div>
      <ReadLine read={read} />
    </div>
  )
}

function Paywall({ read, path }: { read: Read<number>; path: string }) {
  if (read.state !== 'ok') return <Chip tone="danger">not read</Chip>
  const code = read.data
  return (
    <>
      {code === 402 ? (
        <Chip tone="ok">selling</Chip>
      ) : code === 429 ? (
        <Chip tone="muted">not read: rate limited</Chip>
      ) : code === 501 ? (
        <Chip tone="warn">not selling: not configured</Chip>
      ) : (
        <Chip tone="danger">not selling</Chip>
      )}
      <span className="text-xs text-foreground/55">
        an unpaid GET {path} answered HTTP {code}
      </span>
    </>
  )
}

function RailRow({ rail, reads }: { rail: (typeof RAILS)[number]; reads: RailReads }) {
  const { status, paywall, proof } = reads
  const networks =
    status.state === 'ok'
      ? (status.data.networks?.length ? status.data.networks : [{ network: status.data.network, configured: status.data.configured }]).filter(
          (n): n is { network: string; configured?: boolean } => typeof n.network === 'string' && n.network.length > 0,
        )
      : []
  const last = proof.state === 'ok' ? lastSettled(proof.data) : null
  return (
    <div className="bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold tracking-tight text-foreground">{rail.label}</h3>
        <Link to={rail.page} className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline">
          its proof page <ArrowUpRight size={13} className="shrink-0" />
        </Link>
      </div>
      <div className="mt-4 grid gap-5 sm:grid-cols-3">
        <Cell label="Reachable" read={status}>
          {status.state === 'ok' ? (
            <>
              <Chip tone="ok">reachable</Chip>
              {status.data.configured === false && <Chip tone="warn">not configured</Chip>}
              {networks.map((n) => (
                <span key={n.network} className="text-xs text-foreground/60">
                  {chainName(n.network)}
                  {CHAINS.find((c) => c.caip2 === n.network)?.testnet ? ' (testnet)' : ''}
                  {n.configured === false ? ': not configured' : ''}
                </span>
              ))}
            </>
          ) : (
            <Chip tone="danger">read failed</Chip>
          )}
        </Cell>
        <Cell label="Selling" read={paywall}>
          <Paywall read={paywall} path={rail.paywall} />
        </Cell>
        <Cell label="Last settlement in its log" read={proof}>
          {proof.state !== 'ok' ? (
            <Chip tone="danger">log not read</Chip>
          ) : last ? (
            <span>
              <span className="font-mono font-semibold">{ago(last.ts)}</span>{' '}
              <span className="text-xs text-foreground/55">
                {stamp(last.ts)}
                {last.network ? `, ${chainName(last.network)}` : ''}
              </span>
            </span>
          ) : (
            <span className="text-foreground/60">no settled row among the recent rows the log publishes</span>
          )}
        </Cell>
      </div>
    </div>
  )
}

function PasskeyRow({ caip2, read }: { caip2: string; read: Read<Passkey> }) {
  const chain = CHAINS.find((c) => c.caip2 === caip2)
  const p = read.state === 'ok' ? read.data : null
  return (
    <div className="bg-card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-bold tracking-tight text-foreground">{chain?.name ?? caip2}</h3>
        <Chip tone={chain?.testnet ? 'warn' : 'ok'}>{chain?.testnet ? 'testnet' : 'pubnet, real money'}</Chip>
      </div>
      <div className="mt-4">
        <Cell label="Passkey path" read={read}>
          {!p ? (
            <Chip tone="danger">read failed</Chip>
          ) : (
            <>
              <Chip tone={p.served ? 'ok' : 'warn'}>{p.served ? 'served' : 'not served'}</Chip>
              <Chip tone={p.readiness?.allSteps ? 'ok' : 'warn'}>
                {p.readiness?.allSteps ? 'every step ready' : 'some steps answer prepared, nothing submitted'}
              </Chip>
              <span className="text-xs text-foreground/55">
                relay {p.readiness?.relay ? 'configured' : 'not configured'}, operator {p.readiness?.operator ? 'configured' : 'not configured'}
              </span>
            </>
          )}
        </Cell>
        {p?.readiness?.note && <p className="mt-2 max-w-[80ch] text-xs leading-relaxed text-foreground/55">{p.readiness.note}</p>}
      </div>
    </div>
  )
}

const WORKFLOWS = [
  {
    file: 'guardrail-canary.yml',
    name: 'Guardrail canary',
    does: 'Asks the live backend whether the guardrail is enforcing, and calls one paid tool on each selling rail without paying, requiring the 402 challenge. A run fails when one of them answers wrongly, so its pass or fail is a check of the service.',
  },
  {
    file: 'keep-warm.yml',
    name: 'Keep-warm',
    does: 'Requests /health on the backend and on the trust service. It is written never to fail its run, so a green run is not by itself a pass: the HTTP status each attempt drew is in the log of the run.',
  },
]

export default function Status() {
  const [health, setHealth] = useState<Read<Health>>(LOADING)
  const [guardrail, setGuardrail] = useState<Read<Guardrail>>(LOADING)
  const [rails, setRails] = useState<Partial<Record<LogKey, RailReads>>>({})
  const [passkey, setPasskey] = useState<Record<string, Read<Passkey>>>({})
  const [busy, setBusy] = useState(false)
  const loadSeq = useRef(0)

  usePageMeta({
    title: 'Status: what answers right now, read live | A-Identity',
    description:
      'A live read of the A-Identity backend and every payment rail: reachable, selling, last settlement, the running commit and since when. No uptime percentage, only what was read and when.',
    canonical: 'https://a-identity.xyz/status',
  })

  const load = useCallback(() => {
    const seq = loadSeq.current + 1
    loadSeq.current = seq
    const current = () => seq === loadSeq.current
    setBusy(true)
    setHealth(LOADING)
    setGuardrail(LOADING)
    setRails({})
    setPasskey({})
    const jobs: Promise<void>[] = [
      readJson<Health>('/health').then((r) => {
        if (current()) setHealth(r)
      }),
      readJson<Guardrail>('/api/guardrail-status').then((r) => {
        if (current()) setGuardrail(r)
      }),
      ...RAILS.map(async (rail) => {
        const [status, paywall, proof] = await Promise.all([
          readJson<RailStatus>(rail.status),
          probe(rail.paywall),
          readJson<RailProof>(rail.log),
        ])
        if (current()) setRails((prev) => ({ ...prev, [rail.key]: { status, paywall, proof } }))
      }),
      ...STELLAR_NETWORKS.map(async (c) => {
        const r = await readJson<Passkey>(`/api/stellar/passkey/status?network=${encodeURIComponent(c.caip2)}`)
        if (current()) setPasskey((prev) => ({ ...prev, [c.caip2]: r }))
      }),
    ]
    void Promise.all(jobs).then(() => {
      if (current()) setBusy(false)
    })
  }, [])

  // One read when the page opens and one each time the reader asks. No timer: the paywall
  // question is rate limited per caller, and a page left open should not spend that budget.
  // The build stores a copy of this page for readers without scripts. That copy is taken with no
  // backend behind it, so a read made there fails and would be stored as "read failed": the
  // stored copy makes no read and says "reading live" (scripts/prerender.mjs sets the flag).
  useEffect(() => {
    if ((window as unknown as { __A_IDENTITY_SNAPSHOT__?: boolean }).__A_IDENTITY_SNAPSHOT__ === true) return
    load()
    return () => {
      loadSeq.current += 1
    }
  }, [load])

  const h = health.state === 'ok' ? health.data : null
  const loadingRail: RailReads = { status: LOADING, paywall: LOADING, proof: LOADING }

  return (
    <ThemeScope surface="background" className="w-full" style={{ fontFamily: 'var(--font-body)' }}>
      <PageHeader />

      <main>
        <SectionShell size="lg">
          <SectionIntro
            eyebrow={<Eyebrow>Status</Eyebrow>}
            heading={
              <DisplayHeading size="display" className="max-w-[16ch]">
                What answers right now.
              </DisplayHeading>
            }
            lede={
              <Lede>
                Every value below is read live from our backend when you open this page, and each carries the time it
                was read. A read that fails says failed. There is no uptime percentage here, because we do not measure
                one: the record of past checks is the public run history linked at the bottom.
              </Lede>
            }
          />

          <motion.div {...reveal} className="mt-10 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={load}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-full border border-border px-4 py-2 text-xs font-semibold text-foreground/70 transition-colors hover:bg-foreground/[0.04] disabled:opacity-50"
            >
              <RefreshCw size={13} className={busy ? 'animate-spin' : ''} /> {busy ? 'Reading' : 'Read again'}
            </button>
            <span className="text-xs text-foreground/50">One read per question, no retry, no stored result.</span>
          </motion.div>

          {/* The backend itself. */}
          <motion.section {...reveal} className="mt-8">
            <h2 className="text-lg font-bold tracking-tight text-foreground">Backend</h2>
            <div className="mt-3 rounded-2xl border border-border bg-card p-5">
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                <Cell label="Reachable" read={health}>
                  {h ? (
                    <Chip tone={h.status === 'ok' ? 'ok' : 'warn'}>{h.status === 'ok' ? 'reachable' : `answered ${h.status ?? 'without a status'}`}</Chip>
                  ) : (
                    <Chip tone="danger">read failed</Chip>
                  )}
                </Cell>
                <Cell label="Commit it runs" read={health}>
                  {h?.commit && COMMIT.test(h.commit) ? (
                    <a
                      href={`${REPO}/commit/${h.commit}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono font-semibold text-accent hover:underline"
                    >
                      {h.commitShort ?? h.commit.slice(0, 7)} <ArrowUpRight size={13} className="shrink-0" />
                    </a>
                  ) : (
                    <span className="text-foreground/60">{h ? 'not reported' : 'not read'}</span>
                  )}
                </Cell>
                <Cell label="Running since" read={health}>
                  {h?.startedAt ? (
                    <span>
                      <span className="font-mono font-semibold">{ago(h.startedAt)}</span>{' '}
                      <span className="text-xs text-foreground/55">{stamp(h.startedAt)}</span>
                    </span>
                  ) : (
                    <span className="text-foreground/60">{h ? 'not reported' : 'not read'}</span>
                  )}
                </Cell>
                <Cell label="Guardrail self-check" read={guardrail}>
                  {guardrail.state === 'ok' ? (
                    <Chip tone={guardrail.data.enforcing ? 'ok' : 'danger'}>{guardrail.data.enforcing ? 'enforcing' : 'not enforcing'}</Chip>
                  ) : (
                    <Chip tone="danger">read failed</Chip>
                  )}
                </Cell>
              </div>
              <p className="mt-4 max-w-[85ch] text-xs leading-relaxed text-foreground/50">
                Read from GET /health and GET /api/guardrail-status. "Running since" is when this process started, so a
                recent time means a deploy or a restart, not an outage of that length.
              </p>
            </div>
          </motion.section>

          {/* Each payment rail: three separate questions. */}
          <motion.section {...reveal} className="mt-10">
            <h2 className="text-lg font-bold tracking-tight text-foreground">Payment rails</h2>
            <p className="mt-1 max-w-[85ch] text-sm leading-relaxed text-foreground/55">
              Reachable means the rail's own status endpoint answered. Selling means an unpaid request to its paywall
              drew HTTP 402, the status of a payment challenge. This page reads that status only, not the price in the
              answer, and the request carries no payment, so it pays nothing. The last settlement is the
              newest settled row among the recent rows its log publishes.
            </p>
            <div className="mt-3 grid gap-px overflow-hidden rounded-2xl border border-border bg-border">
              {RAILS.map((rail) => (
                <RailRow key={rail.key} rail={rail} reads={rails[rail.key] ?? loadingRail} />
              ))}
            </div>
          </motion.section>

          {/* The Stellar passkey path, per network. */}
          <motion.section {...reveal} className="mt-10">
            <h2 className="text-lg font-bold tracking-tight text-foreground">Stellar passkey vault path</h2>
            <p className="mt-1 max-w-[85ch] text-sm leading-relaxed text-foreground/55">
              Read from GET /api/stellar/passkey/status for each network. A step that lacks its credential answers
              prepared: it is validated and nothing is submitted.{' '}
              <Link to="/stellar/readiness" className="font-semibold text-accent hover:underline">
                The mainnet readiness checklist
              </Link>{' '}
              lists what is done and what is not.
            </p>
            <div className="mt-3 grid gap-px overflow-hidden rounded-2xl border border-border bg-border">
              {STELLAR_NETWORKS.map((c) => (
                <PasskeyRow key={c.caip2} caip2={c.caip2} read={passkey[c.caip2] ?? LOADING} />
              ))}
            </div>
          </motion.section>

          {/* The record of past checks. Linked, not read by this page. */}
          <motion.section {...reveal} className="mt-10 rounded-3xl border border-border bg-card p-6 sm:p-8">
            <h2 className="text-lg font-bold tracking-tight text-foreground">The record of past checks</h2>
            <p className="mt-2 max-w-[85ch] text-sm leading-relaxed text-foreground/60">
              Two scheduled GitHub Actions workflows call the backend from outside and keep a public run history. That
              history is the record we have: each run has a time, and what it found is in the run. This page links it
              and does not read it, so nothing here is a summary of it.
            </p>
            <ul className="mt-4 flex flex-col gap-4">
              {WORKFLOWS.map((w) => (
                <li key={w.file}>
                  <a
                    href={`${REPO}/actions/workflows/${w.file}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-sm font-semibold text-accent hover:underline"
                  >
                    {w.name}: run history <ArrowUpRight size={13} className="shrink-0" />
                  </a>
                  <p className="mt-1 max-w-[85ch] text-xs leading-relaxed text-foreground/55">
                    {w.does}{' '}
                    <a href={`${REPO}/blob/main/.github/workflows/${w.file}`} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">
                      The workflow file
                    </a>
                    .
                  </p>
                </li>
              ))}
            </ul>
            <p className="mt-4 max-w-[85ch] text-xs leading-relaxed text-foreground/50">
              How often they really run: the files ask for every hour and every ten minutes, and GitHub starts scheduled
              runs when it has room. When we read both histories on 2026-12-24, the last eight runs of each were four to
              eight hours apart. So this record is a few checks a day, not continuous monitoring, and a short outage
              between two runs would not appear in it.
            </p>
          </motion.section>
        </SectionShell>
      </main>

      <SiteFooter />
    </ThemeScope>
  )
}
