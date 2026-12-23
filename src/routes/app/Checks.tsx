import { useCallback, useEffect, useState, type FormEvent } from 'react'
import AppPage from '../../components/app/AppPage'
import CopyBlock from '../../components/app/CopyBlock'
import TextLink from '../../components/app/TextLink'
import { AddressField } from '../../components/site/AddressField'
import { EmptyState } from '../../components/site/EmptyState'
import { Notice } from '../../components/site/Notice'
import { Skeleton } from '../../components/ui/skeleton'
import { apiFetch } from '../../lib/api'
import { ago } from '../../lib/format'
import { cn } from '../../lib/utils'
import { authHeaders } from '../../store/auth'

/**
 * Checks: every agent check an Algorand account paid for, each with its on-chain receipt.
 *
 * The addresses come from the signed-in person's own linked wallets. Payers are public on
 * the ledger, so any address can also be pasted and read; nothing here needs a key.
 */

type Receipt = { ts: string; tool: string; amountUsd: number; tx?: string; explorerUrl?: string }
type Receipts = { payer: string; count: number; totalUsd: number; receipts: Receipt[] }
type WalletListing = { session?: { ecosystem: string; address: string } | null; wallets?: { ecosystem: string; address: string }[] }

const ALGORAND_ADDRESS = /^[A-Z2-7]{58}$/

const ASKED: Record<string, string> = {
  risk_check: 'Should I pay this agent?',
  verify_agent: 'Is it who it says it is?',
  reputation_score: 'How has it behaved?',
  agent_passport: 'Everything, in one answer',
  agent_batch_audit: 'A whole shortlist',
  pay_check: 'Is it safe to pay this address?',
}

const MCP_COMMAND = 'claude mcp add a-identity-trust \\\n  -e A_IDENTITY_ALGORAND_MNEMONIC="your 25 words" \\\n  -e A_IDENTITY_MAX_USD_PER_CALL=10 \\\n  -- npx -y @a-identity/trust-mcp'

const shortAddr = (a: string) => `${a.slice(0, 6)}...${a.slice(-4)}`

export default function Checks() {
  const [addresses, setAddresses] = useState<string[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [input, setInput] = useState('')
  const [data, setData] = useState<Receipts | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [walletsRead, setWalletsRead] = useState(false)

  // The signed-in person's Algorand addresses: the one they signed in with, then any linked.
  useEffect(() => {
    let alive = true
    apiFetch('/api/user/wallets', { headers: authHeaders() })
      .then((res) => (res.ok ? (res.json() as Promise<WalletListing>) : null))
      .then((listing) => {
        if (!alive) return
        const found = [
          ...(listing?.session?.ecosystem === 'algorand' ? [listing.session.address] : []),
          ...(listing?.wallets ?? []).filter((w) => w.ecosystem === 'algorand').map((w) => w.address),
        ]
        const unique = [...new Set(found)]
        setAddresses(unique)
        setSelected((cur) => cur ?? unique[0] ?? null)
      })
      .catch(() => {
        /* a guest or a cold backend simply has no linked address; pasting still works */
      })
      .finally(() => {
        if (alive) setWalletsRead(true)
      })
    return () => {
      alive = false
    }
  }, [])

  const load = useCallback(async (payer: string) => {
    setLoading(true)
    setError(null)
    try {
      const res = await apiFetch(`/api/x402/algorand/receipts?payer=${encodeURIComponent(payer)}`)
      if (!res.ok) throw new Error(res.status === 400 ? 'That is not an Algorand address.' : `The receipts could not be read (HTTP ${res.status}).`)
      setData((await res.json()) as Receipts)
    } catch (e) {
      setData(null)
      setError(e instanceof Error ? e.message : 'The receipts could not be read.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (selected) void load(selected)
  }, [selected, load])

  const onLookup = (e: FormEvent) => {
    e.preventDefault()
    const addr = input.trim().toUpperCase()
    if (!ALGORAND_ADDRESS.test(addr)) {
      setFieldError('Paste a 58-character Algorand address.')
      return
    }
    setFieldError(null)
    // The same address again is a second try, which a state change alone would not start.
    if (addr === selected) void load(addr)
    else setSelected(addr)
  }

  const last = data?.receipts[0]
  const count = data?.count ?? 0

  return (
    <AppPage title="Checks" description="Every agent check your account paid for on Algorand, with its receipt.">
      <div className="grid items-start gap-x-12 gap-y-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        {/* The slip: one strip of paper, one line per check, the total where a till prints it. */}
        <section aria-live="polite" aria-busy={loading} className="min-w-0 xl:col-start-1 xl:row-start-1">
          {error ? (
            <Notice tone="careful" title="No receipts to show">
              {error}
            </Notice>
          ) : loading || !walletsRead ? (
            <div className="receipt-slip bg-card px-5 pb-12 pt-7 sm:px-8">
              <span className="sr-only">Reading the receipts</span>
              <Skeleton className="h-6 w-48" />
              <Skeleton className="mt-8 h-5 w-full" />
              <Skeleton className="mt-6 h-5 w-full" />
              <Skeleton className="mt-6 h-5 w-2/3" />
            </div>
          ) : !selected ? (
            <EmptyState title="No Algorand wallet linked">
              Link one in your profile, or paste any address. Nothing here needs a key.
            </EmptyState>
          ) : data && data.receipts.length > 0 ? (
            <div className="receipt-slip bg-card px-5 pb-12 pt-7 sm:px-8">
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                <h2 className="text-xl font-semibold tracking-[-0.02em]">
                  {count === 1 ? '1 check paid' : `${count} checks paid`}
                </h2>
                {last && <p className="text-[15px] text-foreground/75">last one {ago(last.ts)}</p>}
              </div>
              <p className="mt-1 text-[15px] text-foreground/75">
                by <span className="font-mono text-sm">{shortAddr(data.payer)}</span>
              </p>
              <ul className="mt-5 border-t border-foreground/15">
                {data.receipts.map((r) => (
                  <li key={r.tx ?? r.ts} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-5 border-b border-foreground/15 py-4">
                    <span className="text-[17px] font-medium leading-snug">{ASKED[r.tool] ?? r.tool}</span>
                    <span className="justify-self-end text-[17px] font-semibold tabular-nums">${r.amountUsd}</span>
                    <span className="mt-0.5 text-[15px] text-foreground/75">
                      {ago(r.ts)}, <span className="font-mono text-sm">{r.tool}</span>
                    </span>
                    {r.explorerUrl && (
                      <TextLink href={r.explorerUrl} className="justify-self-end" title="The payment on the Algorand explorer">
                        Receipt
                      </TextLink>
                    )}
                  </li>
                ))}
              </ul>
              <p className="flex items-baseline justify-between gap-5 pt-5">
                <span className="text-[17px] text-foreground/80">Total, in USDC</span>
                <span className="text-[28px] font-semibold tracking-[-0.03em] tabular-nums">${data.totalUsd}</span>
              </p>
            </div>
          ) : (
            <EmptyState title="No paid checks from this account yet">Connect your agent, and its first check shows up here.</EmptyState>
          )}
        </section>

        {/* Whose checks: the linked addresses as one press each, plus any address pasted in. */}
        <aside className="flex min-w-0 flex-col gap-10 xl:col-start-2 xl:row-start-1">
          <div>
            <h2 className="text-xl font-semibold tracking-[-0.02em]">Whose checks</h2>
            {!walletsRead && <Skeleton className="mt-4 h-11 w-44 rounded-full" />}
            {addresses.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {addresses.map((a) => (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={selected === a}
                    title={a}
                    onClick={() => setSelected(a)}
                    className={cn(
                      'min-h-11 rounded-full px-4 font-mono text-sm transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
                      selected === a ? 'bg-ink text-cream dark:bg-foreground dark:text-background' : 'bg-foreground/[0.07] hover:bg-foreground/[0.13]',
                    )}
                  >
                    {shortAddr(a)}
                  </button>
                ))}
              </div>
            )}
            {walletsRead && addresses.length === 0 && (
              <TextLink to="/app/profile" className="mt-2">
                Link an Algorand wallet
              </TextLink>
            )}
            <AddressField
              id="checks-address"
              className="mt-5"
              label="Any Algorand address"
              hint={<span role={fieldError ? 'alert' : undefined}>{fieldError ?? 'Payers are public on the ledger, so any address can be read.'}</span>}
              placeholder="58 characters"
              button="Show"
              busy={loading}
              busyLabel="Reading"
              value={input}
              onChange={setInput}
              onSubmit={onLookup}
            />
          </div>

          <div>
            <CopyBlock title="Connect your agent" subtitle="It pays from its own account, and never above its limit" text={MCP_COMMAND} />
            <TextLink to="/check/algorand" className="mt-4">
              Prices and a free try
            </TextLink>
          </div>
        </aside>
      </div>
    </AppPage>
  )
}
