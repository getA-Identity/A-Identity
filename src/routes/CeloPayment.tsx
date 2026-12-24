import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, Clock, Loader2, ShieldAlert, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  createPublicClient,
  http,
  TransactionNotFoundError,
  TransactionReceiptNotFoundError,
  type Hex,
} from 'viem'
import '../styles/proof.css'
import { Toggle, Waiting } from '../components/proof/parts'
import { bought, since } from '../components/proof/words'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import PageStage from '../components/site/PageStage'
import { EmptyState } from '../components/site/EmptyState'
import { Band, BandHead, Split, nth } from '../components/site/Band'
import { Figures } from '../components/site/Figures'
import { Fold, Folds } from '../components/site/Fold'
import { Gate, type GateState } from '../components/site/Gate'
import { Notice } from '../components/site/Notice'
import { Coin } from '../components/site/Rail'
import { Tag } from '../components/site/Tag'
import { Button } from '../components/ui/button'
import { CHAIN_BY_ID, CHAIN_RPC_URLS, CHAIN_USDC } from '../lib/chains'
import { ago, short } from '../lib/format'
import { usePageMeta } from '../lib/head'
import { isList, isNum, isObj, isStr, maybe, readShape } from '../lib/shape'
import { cn } from '../lib/utils'

/**
 * /celo-payment: Celo payments as they arrive.
 *
 * A monitor for the paid checks on our Celo rail. Every row is GET /api/celo/proof verbatim,
 * re-read every 10 seconds while the tab is visible: the settlement log the backend writes at
 * settle time, with our own wallets labelled. Outside payments come from the response's own
 * recentExternal list, so a run of our own checks can never push them off this page. Nothing is
 * simulated, and a row that has not settled never appears.
 *
 * The gate shows the newest outside payment: its token rolls in, the page reads the payment back
 * from the chain, and the gate says what the chain said. It never shows one of our own payments,
 * so the picture cannot pass our traffic off as somebody else's.
 *
 * Each outside payment is read back from the Celo chain in the browser: the receipt must
 * have succeeded and must carry a USDC Transfer from that payer to the pay-to of that day for
 * exactly the logged amount. The public RPC balances across nodes and some of them answer null
 * for a mined receipt, so a null is asked again a few times, then the transaction itself is read:
 * a mined transaction is never shown as waiting for a block. Anything still open is asked again
 * on its own timer, not only when the log answers.
 *
 * The RPC, the explorer and the USDC address come from the generated chain mirror (lib/chains.ts);
 * the pay-to and the retired addresses come from the log. None of them is typed here.
 */

type Row = {
  ts: string | number
  tx?: string
  tool: string
  payer?: string
  network?: string
  amountUsd: number
  internal?: boolean
}

type Proof = {
  payTo?: string
  previousPayTo?: { address: string; until: string }[]
  retiredPayers?: { address: string }[]
  configured: boolean
  totalSettlements: number
  totalUsd: number
  internalSettlements?: number
  externalSettlements?: number
  externalUsd?: number
  recent: Row[]
  /** Newer backends send the latest outside payments on their own; older ones do not. */
  recentExternal?: Row[]
}

const isRow = (r: unknown) => isObj(r) && isStr(r.tool) && isNum(r.amountUsd) && maybe(r.tx, isStr) && maybe(r.payer, isStr)
const isProof = (v: unknown) =>
  isObj(v) &&
  isNum(v.totalSettlements) &&
  isList(v.recent, isRow) &&
  maybe(v.recentExternal, (l) => isList(l, isRow)) &&
  maybe(v.payTo, isStr) &&
  maybe(v.previousPayTo, (l) => isList(l, (a) => isObj(a) && isStr(a.address) && isStr(a.until))) &&
  maybe(v.retiredPayers, (l) => isList(l, (a) => isObj(a) && isStr(a.address)))

type ChainCheck = 'checking' | 'confirmed' | 'mined' | 'waiting' | 'unreachable' | 'mismatch' | 'unknown'

const POLL_MS = 10_000
const RECHECK_MS = 8_000
const RECHECK_PER_TICK = 3
const EXPLORER = CHAIN_BY_ID.celo.explorer
const RPC = CHAIN_RPC_URLS.celo[0]
const USDC = CHAIN_USDC.celo
/** keccak256("Transfer(address,address,uint256)"), the ERC-20 event every USDC payment emits. */
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const OPEN_STATES: ReadonlySet<ChainCheck> = new Set(['mined', 'waiting', 'unreachable'])

/** A backend timestamp (ISO string, epoch seconds or ms) as a Date, or null when it does not parse. */
function parseTs(ts: string | number): Date | null {
  const d = new Date(typeof ts === 'number' ? (ts < 1e12 ? ts * 1000 : ts) : ts)
  return Number.isNaN(d.getTime()) ? null : d
}
const agoOf = (ts: string | number) => {
  const d = parseTs(ts)
  return d ? ago(d.toISOString()) : '-'
}
const utcOf = (ts: string | number) => {
  const d = parseTs(ts)
  return d ? `${d.toISOString().slice(0, 19).replace('T', ' ')} UTC` : 'time not recorded'
}
const rowKey = (r: Row) => (r.tx ? r.tx.toLowerCase() : `${String(r.ts)}:${r.payer ?? ''}:${r.tool}`)
const usd = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 6 })}`
const addrTopic = (a: string) => `0x${'0'.repeat(24)}${a.slice(2).toLowerCase()}`
const fromTopic = (t: string) => `0x${t.slice(26)}`.toLowerCase()
const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms))

/** The address a row was paid to: the pay-to that was current when it settled. */
function recipientOf(row: Row, proof: Proof): string | null {
  const when = parseTs(row.ts)?.getTime()
  if (when !== undefined) {
    const older = [...(proof.previousPayTo ?? [])].sort((a, b) => Date.parse(a.until) - Date.parse(b.until))
    for (const p of older) {
      if (when < Date.parse(p.until)) return p.address.toLowerCase()
    }
  }
  return proof.payTo ? proof.payTo.toLowerCase() : null
}

/** Reads one settlement back from the chain. The log is never taken on trust here. */
async function checkOnChain(
  client: ReturnType<typeof createPublicClient>,
  row: Row,
  recipient: string | null,
): Promise<ChainCheck> {
  if (!USDC || !row.tx) return 'unreachable'
  if (!recipient) return 'unknown'
  const hash = row.tx as Hex
  try {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        const receipt = await client.getTransactionReceipt({ hash })
        if (receipt.status !== 'success') return 'mismatch'
        const want = BigInt(Math.round(row.amountUsd * 10 ** USDC.decimals))
        const payer = row.payer ? addrTopic(row.payer) : null
        const matched = receipt.logs.some(
          (log) =>
            log.address.toLowerCase() === USDC.address.toLowerCase() &&
            log.topics[0] === TRANSFER_TOPIC &&
            (payer === null || log.topics[1]?.toLowerCase() === payer) &&
            log.topics[2] !== undefined &&
            fromTopic(log.topics[2]) === recipient &&
            BigInt(log.data) === want,
        )
        return matched ? 'confirmed' : 'mismatch'
      } catch (e) {
        // One node answering null proves nothing: the next request may reach another one.
        if (!(e instanceof TransactionReceiptNotFoundError)) throw e
        await sleep(500)
      }
    }
    // Still no receipt. Ask for the transaction itself before saying anything about blocks.
    try {
      const tx = await client.getTransaction({ hash })
      return tx.blockNumber !== null ? 'mined' : 'waiting'
    } catch (e) {
      return e instanceof TransactionNotFoundError ? 'waiting' : 'unreachable'
    }
  } catch {
    return 'unreachable'
  }
}

const link = 'font-medium text-accent underline underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring'

function ExplorerLink({ path, children, label }: { path: string; children: ReactNode; label: string }) {
  return (
    <a
      href={`${EXPLORER}/${path}`}
      target="_blank"
      rel="noopener noreferrer"
      className="-my-3 inline-flex items-center gap-1 py-3 font-mono text-small underline decoration-foreground/35 underline-offset-4 hover:decoration-foreground focus-visible:outline-hidden focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="sr-only">{label}: </span>
      {children}
      <ArrowUpRight size={16} className="shrink-0" aria-hidden="true" />
    </a>
  )
}

/** Whose money it was. An outside payment also carries the token, so the two never look alike. */
function Who({ internal, retired }: { internal?: boolean; retired: boolean }) {
  if (retired) return <Tag>Old address</Tag>
  return internal ? <Tag>Our own</Tag> : <Tag tone="live">From outside</Tag>
}

/**
 * What the chain said about one payment: on the gate, and in words beside the row. For a payment
 * that is on the chain the token rolls through and the owl stays neutral. The green owl means
 * "you can pay this one" everywhere else, and here somebody has already paid.
 */
const CHAIN: Record<ChainCheck, { gate: GateState; words: string; line: string; cls?: string; Icon?: typeof Clock }> = {
  checking: { gate: 'looking', words: 'Looking for its receipt', line: 'Looking for its receipt' },
  confirmed: { gate: 'seen', words: 'In the public record', line: 'In the public record', cls: 'font-medium text-ok', Icon: ShieldCheck },
  mined: { gate: 'looking', words: 'Looking for its receipt', line: 'Recorded, reading the receipt again', Icon: Clock },
  waiting: { gate: 'unknown', words: 'Not recorded yet', line: 'Not in the public record yet', cls: 'text-warn', Icon: Clock },
  unreachable: { gate: 'error', words: 'Record not reached', line: 'Public record not reached, asking again', Icon: Clock },
  unknown: { gate: 'error', words: 'Cannot check this', line: 'Receiver not known, cannot check' },
  mismatch: { gate: 'stop', words: 'Does not match', line: 'Does not match the public record', cls: 'font-medium text-danger', Icon: ShieldAlert },
}

function ChainMark({ state = 'checking' }: { state?: ChainCheck }) {
  const c = CHAIN[state]
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-small', c.cls ?? 'text-foreground/75')}>
      {state === 'checking' ? <Loader2 size={15} className="shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : c.Icon ? <c.Icon size={16} className="shrink-0" aria-hidden="true" /> : null}
      {c.line}
    </span>
  )
}

function LiveDot({ tone }: { tone: string }) {
  return <span aria-hidden="true" className={cn('h-2.5 w-2.5 shrink-0 rounded-full', tone)} />
}

export default function CeloPayment() {
  usePageMeta({
    title: 'Celo payments, live | A-Identity',
    description:
      'Paid A-Identity checks on Celo as they arrive. Our own payments are marked, and each one from outside is compared with the public record.',
    canonical: 'https://a-identity.xyz/celo-payment',
    noindex: true,
  })

  const [proof, setProof] = useState<Proof | null>(null)
  const [failure, setFailure] = useState<null | 'unreachable' | 'missing'>(null)
  const [checkedAt, setCheckedAt] = useState<number | null>(null)
  const [now, setNow] = useState(0)
  const [hidden, setHidden] = useState(false)
  const [onlyOutside, setOnlyOutside] = useState(true)
  const [arrived, setArrived] = useState<Set<string>>(() => new Set())
  const [checks, setChecks] = useState<Record<string, ChainCheck>>({})
  const seq = useRef(0)
  /** The ticket of the request in flight, so a superseded one never blocks a new one. */
  const inFlight = useRef<number | null>(null)
  const seenAtOpen = useRef<Set<string> | null>(null)
  const asked = useRef<Set<string>>(new Set())
  /** Outside rows whose chain check is still open, asked again on their own timer. */
  const open = useRef<Map<string, { row: Row; recipient: string | null }>>(new Map())
  /** Two short tries, so a network that says nothing is reported within half a minute. The timer below asks again. */
  const client = useMemo(() => createPublicClient({ transport: http(RPC, { timeout: 10_000, retryCount: 1 }) }), [])

  const load = useCallback(async () => {
    if (inFlight.current !== null) return
    const mine = seq.current + 1
    seq.current = mine
    inFlight.current = mine
    try {
      const data = await readShape<Proof>('/api/celo/proof', isProof)
      if (mine !== seq.current) return
      const outside = Array.isArray(data.recentExternal)
        ? data.recentExternal
        : (Array.isArray(data.recent) ? data.recent : []).filter((r) => !r.internal)
      const keys = [...(Array.isArray(data.recent) ? data.recent : []), ...outside].map(rowKey)
      if (seenAtOpen.current === null) {
        seenAtOpen.current = new Set(keys)
      } else {
        const fresh = keys.filter((k) => !seenAtOpen.current?.has(k))
        if (fresh.length) setArrived((prev) => new Set([...prev, ...fresh]))
      }
      setProof(data)
      setFailure(null)
      setCheckedAt(Date.now())
    } catch (e: unknown) {
      if (mine !== seq.current) return
      const code = (e as { status?: number }).status
      setFailure(code === 404 || code === 501 ? 'missing' : 'unreachable')
    } finally {
      if (inFlight.current === mine) inFlight.current = null
    }
  }, [])

  // Poll while the tab is visible, and catch up at once when it becomes visible again.
  useEffect(() => {
    void load()
    const id = window.setInterval(() => {
      if (!document.hidden) void load()
    }, POLL_MS)
    const onVisibility = () => {
      setHidden(document.hidden)
      if (!document.hidden) void load()
    }
    setHidden(document.hidden)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisibility)
      seq.current += 1
      inFlight.current = null
    }
  }, [load])

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])

  const runCheck = useCallback(
    (key: string, row: Row, recipient: string | null) => {
      void checkOnChain(client, row, recipient).then((state) => {
        setChecks((c) => ({ ...c, [key]: state }))
        if (OPEN_STATES.has(state)) open.current.set(key, { row, recipient })
        else open.current.delete(key)
      })
    },
    [client],
  )

  const outsideRows = useMemo<Row[]>(() => {
    if (!proof) return []
    if (Array.isArray(proof.recentExternal)) return proof.recentExternal
    return (Array.isArray(proof.recent) ? proof.recent : []).filter((r) => !r.internal)
  }, [proof])

  // Every outside payment is read back from the chain once, as soon as it shows up.
  useEffect(() => {
    if (!proof) return
    for (const row of outsideRows) {
      if (!row.tx) continue
      const key = row.tx.toLowerCase()
      if (asked.current.has(key)) continue
      asked.current.add(key)
      setChecks((c) => (c[key] ? c : { ...c, [key]: 'checking' }))
      runCheck(key, row, recipientOf(row, proof))
    }
  }, [proof, outsideRows, runCheck])

  // Checks that are still open are asked again on their own timer, a few at a time.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.hidden) return
      const batch = [...open.current.entries()].slice(0, RECHECK_PER_TICK)
      for (const [key, { row, recipient }] of batch) {
        open.current.delete(key)
        runCheck(key, row, recipient)
      }
    }, RECHECK_MS)
    return () => window.clearInterval(id)
  }, [runCheck])

  const rows = proof && Array.isArray(proof.recent) ? proof.recent : []
  const shown = onlyOutside ? outsideRows : rows
  const retired = new Set((proof?.retiredPayers ?? []).map((r) => r.address.toLowerCase()))
  const outsideWallets = new Set(outsideRows.map((r) => (r.payer ?? '').toLowerCase()).filter(Boolean)).size
  const outsideCount = proof ? (proof.externalSettlements ?? outsideRows.length) : null
  const lastOutside = outsideRows[0]
  const newOutside = outsideRows.filter((r) => arrived.has(rowKey(r))).length
  const secondsAgo = checkedAt ? Math.max(0, Math.round((now - checkedAt) / 1000)) : null
  const hiddenOutside = (outsideCount ?? 0) > 0 && outsideRows.length === 0

  const latestState: ChainCheck = lastOutside?.tx ? (checks[lastOutside.tx.toLowerCase()] ?? 'checking') : 'unknown'
  const gate: { state: GateState; words: string } = !proof
    ? failure
      ? { state: 'error', words: 'No answer from the list' }
      : { state: 'idle', words: 'Reading the list' }
    : lastOutside
      ? { state: CHAIN[latestState].gate, words: CHAIN[latestState].words }
      : { state: 'idle', words: 'Waiting for one' }

  const status = hidden ? (
    <>
      <LiveDot tone="bg-foreground/40" /> Paused while this tab is in the background
    </>
  ) : !proof ? (
    failure ? (
      <>
        <LiveDot tone="bg-[var(--danger-text)]" /> Not connected yet
      </>
    ) : (
      <>
        <LiveDot tone="bg-foreground/40" /> Connecting
      </>
    )
  ) : failure ? (
    <>
      <LiveDot tone="bg-[var(--warn-text)]" /> The last refresh failed, trying again
    </>
  ) : (
    <>
      <LiveDot tone="bg-[var(--ok-text)]" /> Live
    </>
  )

  return (
    <ThemeScope surface="background" className="min-h-screen w-full">

      <main className="proof-page">
        <PageStage
          tone="lilac"
          title="Payments on Celo, live."
          lede="Every paid check on Celo shows up here within seconds. We compare each payment from outside with Celo's public record."
          prop={{ node: <Gate key={lastOutside ? rowKey(lastOutside) : 'none'} className="gate-size" state={gate.state} words={gate.words} /> }}
          coin={false}
        >
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body">
            <span role="status" className="inline-flex items-center gap-2.5 font-medium">
              {status}
            </span>
            <span className="text-small text-foreground/80">{secondsAgo === null ? (failure ? 'The list did not answer.' : 'Loading the list.') : `Read ${secondsAgo}s ago, again every 10 seconds.`}</span>
          </p>
        </PageStage>

        <Band tone="ink" stand label="Newest outside payment">
          <p className="sr-only" role="status" aria-live="polite">
            {newOutside > 0 ? `${newOutside} new outside payment${newOutside === 1 ? '' : 's'} since you opened this page` : ''}
          </p>
          {failure && !proof && (
            <Notice
              tone="careful"
              title="No answer from the list."
              className="mb-[var(--head)]"
              action={
                <Button type="button" variant="secondary" onClick={() => void load()}>
                  Try again
                </Button>
              }
            >
              {failure === 'missing' ? 'Our service answered, but the list of payments on Celo is not available right now.' : 'Our service could not be reached just now. It may be waking up, which can take up to a minute.'}
            </Notice>
          )}
          {lastOutside && (
            <div className="grid-12 mb-[var(--head)] items-end !gap-y-8">
              <div className="lg:col-span-8">
                <h2 className="flex flex-wrap items-center gap-3 text-body text-foreground/80">
                  The newest outside payment
                  {newOutside > 0 && <Tag tone="accent">{`${newOutside} new since you opened this page`}</Tag>}
                </h2>
                <p className="mt-3 text-figure font-semibold">
                  {usd(lastOutside.amountUsd)} in USDC, <span className="inline-block">{agoOf(lastOutside.ts)}</span>
                </p>
              </div>
              <dl className="grid gap-3 text-body lg:col-span-4">
                {lastOutside.payer && (
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-foreground/80">From</dt>
                    <dd>
                      <ExplorerLink path={`address/${lastOutside.payer}`} label="Payer">{short(lastOutside.payer)}</ExplorerLink>
                    </dd>
                  </div>
                )}
                {lastOutside.tx && (
                  <>
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-foreground/80">Receipt</dt>
                      <dd>
                        <ExplorerLink path={`tx/${lastOutside.tx}`} label="Receipt">{short(lastOutside.tx, 6)}</ExplorerLink>
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-foreground/80">Compared</dt>
                      <dd>
                        <ChainMark state={latestState} />
                      </dd>
                    </div>
                  </>
                )}
              </dl>
            </div>
          )}
          <Figures
            size="sm"
            label="Payments on Celo in numbers"
            items={[
              { value: outsideCount === null ? (failure ? 'No answer' : null) : outsideCount.toLocaleString('en-US'), label: 'outside payments', note: proof && proof.externalSettlements === undefined ? 'in the latest 50' : 'on the list we keep', tone: 'accent' },
              { value: proof ? outsideWallets.toLocaleString('en-US') : failure ? 'No answer' : null, label: 'outside wallets', note: 'in the latest 50' },
              {
                ...(lastOutside ? since(agoOf(lastOutside.ts), 'the last outside payment') : { value: proof ? (hiddenOutside ? 'Older' : 'None yet') : failure ? 'No answer' : null, label: 'last outside payment' }),
                note: hiddenOutside ? 'before the latest 50' : undefined,
              },
              { value: proof ? proof.totalSettlements.toLocaleString('en-US') : failure ? 'No answer' : null, label: 'payments in all', note: 'our own included' },
            ]}
          />
        </Band>

        <Band tone="white">
          <BandHead
            title={onlyOutside ? 'Outside payments.' : 'The latest 50.'}
            aside={
              <Toggle
                label="Which payments to show"
                value={onlyOutside ? 'outside' : 'all'}
                options={[
                  { id: 'outside', label: 'Outside only' },
                  { id: 'all', label: 'All, latest 50' },
                ]}
                onChange={(id) => setOnlyOutside(id === 'outside')}
              />
            }
          />

          {!proof ? (
            failure ? (
              <Waiting>The list of payments gave no answer just now. This page asks again every 10 seconds.</Waiting>
            ) : (
              <div aria-hidden="true" className="space-y-6">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-6 animate-pulse rounded-full bg-foreground/[0.09] motion-reduce:animate-none" />
                ))}
              </div>
            )
          ) : shown.length === 0 ? (
            <EmptyState
              pose={onlyOutside && !hiddenOutside ? 'thinking' : 'resting'}
              title={onlyOutside ? (hiddenOutside ? 'None among the latest 50.' : 'No outside payment yet.') : 'Nothing has been paid on Celo yet.'}
            >
              {onlyOutside ? (
                hiddenOutside ? (
                  <>
                    {outsideCount} outside payment{outsideCount === 1 ? ' is' : 's are'} on the list, none among the latest 50. How many there are, and what was paid in all, is on the{' '}
                    <Link to="/celo-proof" className={link}>
                      page with our numbers on Celo
                    </Link>
                    .
                  </>
                ) : (
                  'Keep this page open: a new payment appears here on its own within seconds.'
                )
              ) : null}
            </EmptyState>
          ) : (
            <ul className="border-t border-border">
              {shown.map((r, i) => {
                const key = rowKey(r)
                const isRetired = !!r.payer && retired.has(r.payer.toLowerCase())
                const outside = !r.internal && !isRetired
                return (
                  <li key={key} className="proof-row rise grid grid-cols-[44px_minmax(0,1fr)] gap-x-4 gap-y-2 py-5 lg:min-h-[88px] lg:grid-cols-[44px_1.15fr_1fr_1.15fr_1.35fr] lg:items-center lg:gap-x-6 lg:py-3" style={nth(Math.min(i, 5))}>
                    {outside ? (
                      <Coin size={44} className="h-11 w-11 max-lg:row-span-4" />
                    ) : (
                      <span aria-hidden="true" className="block h-11 w-11 rounded-full border-2 border-dashed border-foreground/30 max-lg:row-span-4" />
                    )}
                    <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
                      <Who internal={r.internal} retired={isRetired} />
                      {arrived.has(key) && <Tag tone="accent">New</Tag>}
                      {r.payer ? (
                        <ExplorerLink path={`address/${r.payer}`} label="Payer">
                          {short(r.payer)}
                        </ExplorerLink>
                      ) : (
                        <span className="text-small text-foreground/75">Who paid is not recorded</span>
                      )}
                    </div>
                    <div>
                      <span className="block text-body font-medium tabular-nums">{usd(r.amountUsd)} USDC</span>
                      <span className="block text-small text-foreground/75">for {bought(r.tool)}</span>
                    </div>
                    <div>
                      <span className="block text-body">{agoOf(r.ts)}</span>
                      <span className="block text-small tabular-nums text-foreground/75">{utcOf(r.ts)}</span>
                    </div>
                    <div className="flex flex-col items-start gap-1 lg:items-end">
                      {r.tx ? (
                        <ExplorerLink path={`tx/${r.tx}`} label="Receipt">
                          {short(r.tx, 6)}
                        </ExplorerLink>
                      ) : (
                        <span className="text-small text-foreground/75">No receipt recorded</span>
                      )}
                      {!r.internal && r.tx ? <ChainMark state={checks[r.tx.toLowerCase()]} /> : null}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}

        </Band>

        <Band>
          <Split title="How to read it.">
          <Folds>
            <Fold title="Whose money is it?">
              <p>
                "Our own" is a payment from a wallet we list as ours. "Old address" is one we gave up. Neither counts as a payment from outside. Everybody else does.
              </p>
            </Fold>
            <Fold title="What is counted, and how a payment is checked">
              <p>
                You see the latest payments, and the totals cover everything the list still keeps. "In the public record" means that we found the receipt on Celo: the payment
                went through, from this payer to the address we were paid at on that day, for exactly this amount.
              </p>
              <p className="mt-3">
                <Link to="/celo-proof" className={link}>
                  See our numbers on Celo
                </Link>
              </p>
            </Fold>
          </Folds>
          </Split>
        </Band>
      </main>

      <SiteFooter call={{ title: 'Know who gets the money before you pay.', to: '/contact', label: 'Talk to us', second: { href: '/how-it-works', label: 'See how it works' } }} />
    </ThemeScope>
  )
}
