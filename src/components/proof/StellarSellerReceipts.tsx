/**
 * Seller receipts on the Stellar x402 rail: the settled payments, per receiving account.
 *
 * A public read of GET /api/x402/stellar/receipts, which serves the settled rows of the
 * backend's own settlement log, newest first. A seller pastes the account they are paid at
 * (payTo) and sees what settled for it; with no filter the block lists every receiving
 * account in the log.
 *
 * Each row says three things a total would hide: whether the payer is one of our own
 * accounts (internal) or not (external), whether the receiving account is ours or an
 * outside seller's, and whether the payment was our own sale or one our facilitator only
 * moved for another payTo. Facilitated payments are summed on their own line and are never
 * added to our revenue or to the external count of our own sales.
 *
 * A backend that does not serve the endpoint yet answers 404, and the block says exactly
 * that instead of drawing an empty list, which would read as "no receipts".
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUpRight, RefreshCw } from 'lucide-react'
import { apiFetch } from '../../lib/api'
import { CHAINS } from '../../lib/chains'
import { ago, short } from '../../lib/format'
import { Skeleton } from '../ui/skeleton'

type Sum = { count: number; usd: number }

type Receipt = {
  ts: string
  network: string
  testnet: boolean | null
  payer: string
  payerLabel: 'internal' | 'external'
  payTo: string
  seller: 'ours' | 'outside'
  kind: 'own-sale' | 'facilitated'
  amountUsd: number
  assetSymbol: string
  tool: string
  tx: string | null
  explorerUrl: string | null
  broadcaster: string
  kit: string | null
}

type Seller = { payTo: string; seller: 'ours' | 'outside'; network: string; count: number; usd: number }

type ReceiptsResponse = {
  readAt: string
  filter: { payTo: string | null; network: string | null }
  total: number
  nextCursor: string | null
  notSettled?: { reverted: number; ambiguous: number }
  accounting?: {
    ownSales: Sum & { internalPayer: Sum; externalPayer: Sum }
    facilitated: Sum & { ourSeller: Sum; outsideSeller: Sum; outsideSellerAccounts: number }
  }
  sellers?: Seller[]
  receipts: Receipt[]
}

type State =
  | { phase: 'loading' }
  | { phase: 'ready'; data: ReceiptsResponse; rows: Receipt[] }
  | { phase: 'absent' }
  | { phase: 'failed'; error: string }

const PAGE = 25
const STELLAR = CHAINS.filter((c) => c.ecosystem === 'stellar')
/** A Stellar account (G...) or contract (C...) StrKey, by shape. The backend checks it properly. */
const STRKEY = /^[GC][A-Z2-7]{55}$/

const usd = (n: number) => `${n.toLocaleString('en-US', { maximumFractionDigits: 7 })} USD`
const netName = (caip2: string) => CHAINS.find((c) => c.caip2 === caip2)?.name ?? caip2
const utc = (iso: string) => {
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
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${cls}`}>{children}</span>
}

function Party({ label, address, chip }: { label: string; address: string; chip: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <span className="text-[11px] uppercase tracking-wide text-foreground/45">{label}</span>
      <span className="font-mono text-xs text-foreground/80" title={address}>
        {short(address)}
      </span>
      {chip}
    </div>
  )
}

export default function StellarSellerReceipts({ className = '' }: { className?: string }) {
  const [state, setState] = useState<State>({ phase: 'loading' })
  const [payTo, setPayTo] = useState('')
  const [network, setNetwork] = useState('')
  const [draft, setDraft] = useState('')
  const [more, setMore] = useState(false)
  const seq = useRef(0)

  const read = useCallback(async (filter: { payTo: string; network: string }, cursor: string | null, keep: Receipt[]) => {
    const mine = seq.current + 1
    seq.current = mine
    const q = new URLSearchParams({ limit: String(PAGE) })
    if (filter.payTo) q.set('payTo', filter.payTo)
    if (filter.network) q.set('network', filter.network)
    if (cursor) q.set('cursor', cursor)
    try {
      const res = await apiFetch(`/api/x402/stellar/receipts?${q.toString()}`)
      if (mine !== seq.current) return
      if (res.status === 404) return setState({ phase: 'absent' })
      if (!res.ok) return setState({ phase: 'failed', error: `HTTP ${res.status}` })
      const data = (await res.json()) as ReceiptsResponse
      if (mine !== seq.current) return
      setState({ phase: 'ready', data, rows: [...keep, ...(data.receipts ?? [])] })
    } catch (e) {
      if (mine === seq.current) setState({ phase: 'failed', error: e instanceof Error ? e.message : String(e) })
    }
  }, [])

  useEffect(() => {
    void read({ payTo, network }, null, [])
    return () => {
      seq.current += 1
    }
  }, [read, payTo, network])

  const reload = () => {
    setState({ phase: 'loading' })
    void read({ payTo, network }, null, [])
  }
  const loadMore = async () => {
    if (state.phase !== 'ready' || !state.data.nextCursor) return
    setMore(true)
    await read({ payTo, network }, state.data.nextCursor, state.rows)
    setMore(false)
  }
  const apply = (value: string) => {
    const v = value.trim()
    if (v !== '' && !STRKEY.test(v)) return
    setState({ phase: 'loading' })
    setPayTo(v)
  }

  const draftBad = draft.trim() !== '' && !STRKEY.test(draft.trim())
  const data = state.phase === 'ready' ? state.data : null
  const a = data?.accounting
  const sellers = data?.sellers ?? []

  return (
    <div className={className}>
      <h2 className="text-lg font-bold tracking-tight text-foreground">Seller receipts</h2>
      <p className="mt-1 max-w-[85ch] text-sm leading-relaxed text-foreground/55">
        Settled payments on the Stellar x402 rail, per receiving account. A receipt is a payment our own read of the
        ledger found, whoever broadcast it. Paste the account you are paid at to see its receipts.
      </p>

      <form
        className="mt-4 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          apply(draft)
        }}
      >
        <label className="flex min-w-[260px] flex-1 flex-col gap-1">
          <span className="text-[11px] uppercase tracking-wide text-foreground/45">Receiving account (payTo)</span>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            list="stellar-receipt-sellers"
            spellCheck={false}
            autoComplete="off"
            placeholder="G... or C..., or leave empty for every account"
            aria-invalid={draftBad}
            className="w-full rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs text-foreground placeholder:text-foreground/35 focus:outline-none focus:ring-2 focus:ring-accent/40"
          />
          <datalist id="stellar-receipt-sellers">
            {sellers.map((s) => (
              <option key={`${s.network}|${s.payTo}`} value={s.payTo}>
                {`${s.seller === 'ours' ? 'ours' : 'outside seller'}, ${netName(s.network)}, ${s.count} settled`}
              </option>
            ))}
          </datalist>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] uppercase tracking-wide text-foreground/45">Network</span>
          <select
            value={network}
            onChange={(e) => {
              setState({ phase: 'loading' })
              setNetwork(e.target.value)
            }}
            className="rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
          >
            <option value="">Every Stellar network</option>
            {STELLAR.map((c) => (
              <option key={c.caip2} value={c.caip2}>
                {c.name}
                {c.testnet ? ' (testnet)' : ' (real money)'}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          disabled={draftBad}
          className="rounded-full border border-border px-4 py-2 text-xs font-semibold text-foreground/70 transition-colors hover:bg-foreground/[0.04] disabled:opacity-50"
        >
          Show receipts
        </button>
        {payTo && (
          <button
            type="button"
            onClick={() => {
              setDraft('')
              apply('')
            }}
            className="rounded-full px-3 py-2 text-xs font-semibold text-accent hover:underline"
          >
            Clear filter
          </button>
        )}
      </form>
      {draftBad && (
        <p className="mt-2 text-xs text-danger">That is not a Stellar address: 56 characters, starting with G or C.</p>
      )}

      {state.phase === 'loading' && (
        <div className="mt-4 grid gap-px overflow-hidden rounded-2xl border border-border bg-border">
          {[0, 1].map((i) => (
            <div key={i} className="bg-card p-5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="mt-3 h-3 w-full" />
            </div>
          ))}
        </div>
      )}

      {state.phase === 'absent' && (
        <p className="mt-4 rounded-2xl border border-border bg-card p-5 text-sm text-foreground/60">
          The backend answering this page does not serve the receipts read yet (HTTP 404). Nothing is shown rather than
          an empty list, because an empty list would say there are no receipts.
        </p>
      )}

      {state.phase === 'failed' && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-5">
          <p className="text-sm text-foreground/60">The receipts could not be read ({state.error}). This is a failed read, not an empty log.</p>
          <button
            type="button"
            onClick={reload}
            className="inline-flex items-center gap-1.5 rounded-full border border-border px-4 py-2 text-xs font-semibold text-foreground/70 transition-colors hover:bg-foreground/[0.04]"
          >
            <RefreshCw size={13} /> Read again
          </button>
        </div>
      )}

      {state.phase === 'ready' && data && (
        <>
          {a && (
            <div className="mt-4 grid gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-2">
              <div className="bg-card p-5">
                <span className="text-[11px] uppercase tracking-wide text-foreground/45">Our own sales</span>
                <p className="mt-1 font-mono text-xl font-bold tracking-tight text-foreground">
                  {a.ownSales.count} <span className="text-sm font-semibold text-foreground/60">{usd(a.ownSales.usd)}</span>
                </p>
                <p className="mt-1 text-xs leading-relaxed text-foreground/55">
                  {a.ownSales.internalPayer.count} from our own accounts (internal), {a.ownSales.externalPayer.count} from
                  others (external).
                </p>
              </div>
              <div className="bg-card p-5">
                <span className="text-[11px] uppercase tracking-wide text-foreground/45">Facilitated for another payTo</span>
                <p className="mt-1 font-mono text-xl font-bold tracking-tight text-foreground">
                  {a.facilitated.count} <span className="text-sm font-semibold text-foreground/60">{usd(a.facilitated.usd)}</span>
                </p>
                <p className="mt-1 text-xs leading-relaxed text-foreground/55">
                  Moved by our facilitator, recorded at the value that moved, and in neither our revenue nor the external
                  count on the left. {a.facilitated.outsideSeller.count} to {a.facilitated.outsideSellerAccounts} outside
                  seller {a.facilitated.outsideSellerAccounts === 1 ? 'account' : 'accounts'}, {a.facilitated.ourSeller.count}{' '}
                  to other accounts of ours.
                </p>
              </div>
            </div>
          )}

          {state.rows.length === 0 ? (
            <p className="mt-3 rounded-2xl border border-border bg-card p-5 text-sm text-foreground/60">
              {data.filter.payTo
                ? 'No settled payment to this account is in the log.'
                : 'No settled payment is in the log for this filter.'}
            </p>
          ) : (
            <div className="mt-3 grid gap-px overflow-hidden rounded-2xl border border-border bg-border">
              {state.rows.map((r, i) => (
                <div key={`${r.tx ?? r.ts}-${i}`} className="bg-card p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Chip tone={r.testnet === false ? 'ok' : 'warn'}>
                        {r.testnet === false ? 'pubnet, real money' : r.testnet ? 'testnet' : r.network}
                      </Chip>
                      <Chip tone={r.kind === 'own-sale' ? 'muted' : 'warn'}>{r.kind === 'own-sale' ? 'our own sale' : 'facilitated, not our revenue'}</Chip>
                      <span className="font-mono text-sm font-semibold text-foreground">
                        {r.amountUsd.toLocaleString('en-US', { maximumFractionDigits: 7 })} {r.assetSymbol}
                      </span>
                      <span className="text-xs text-foreground/50">{r.tool}</span>
                    </div>
                    <span className="text-xs text-foreground/55" title={r.ts}>
                      {utc(r.ts)} ({ago(r.ts)})
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
                    <Party
                      label="Payer"
                      address={r.payer}
                      chip={<Chip tone={r.payerLabel === 'external' ? 'ok' : 'muted'}>{r.payerLabel}</Chip>}
                    />
                    <Party
                      label="Paid to"
                      address={r.payTo}
                      chip={<Chip tone={r.seller === 'outside' ? 'ok' : 'muted'}>{r.seller === 'outside' ? 'outside seller' : 'ours'}</Chip>}
                    />
                    {r.kit && (
                      <span className="text-xs text-foreground/55">
                        kit <span className="font-mono text-foreground/75">{r.kit}</span> (self-reported)
                      </span>
                    )}
                    {r.explorerUrl ? (
                      <a
                        href={r.explorerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-accent hover:underline"
                      >
                        {r.tx ? short(r.tx) : 'transaction'} <ArrowUpRight size={13} className="shrink-0" />
                      </a>
                    ) : (
                      <span className="text-xs text-foreground/45">no transaction link</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-3">
            {data.nextCursor && (
              <button
                type="button"
                onClick={() => void loadMore()}
                disabled={more}
                className="rounded-full border border-border px-4 py-2 text-xs font-semibold text-foreground/70 transition-colors hover:bg-foreground/[0.04] disabled:opacity-50"
              >
                {more ? 'Reading' : `Show more (${state.rows.length} of ${data.total})`}
              </button>
            )}
            <span className="text-xs text-foreground/50">
              Live, read {utc(data.readAt)} from GET /api/x402/stellar/receipts. {data.total} settled
              {data.notSettled ? `, ${data.notSettled.reverted} reverted and ${data.notSettled.ambiguous} unconfirmed not listed` : ''}. The log
              keeps its newest rows, so this is not every payment since the rail opened.
            </span>
          </div>
        </>
      )}
    </div>
  )
}
