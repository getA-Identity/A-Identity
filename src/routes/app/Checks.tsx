import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import AppPage from '../../components/app/AppPage'
import { usdc } from '../../components/app/money'
import TextLink from '../../components/app/TextLink'
import { AddressField } from '../../components/site/AddressField'
import { CodeBlock } from '../../components/site/CodeBlock'
import { EmptyState } from '../../components/site/EmptyState'
import { Notice } from '../../components/site/Notice'
import { StandingObject } from '../../components/site/ObjectPicture'
import { Rail } from '../../components/site/Rail'
import { DisplayHeading } from '../../components/ui/display'
import { Panel } from '../../components/ui/panel'
import { Skeleton } from '../../components/ui/skeleton'
import { apiFetch, readJson } from '../../lib/api'
import { noteRead } from '../../lib/platformAgents'
import { ago } from '../../lib/format'
import { cn } from '../../lib/utils'
import { authHeaders } from '../../store/auth'
import '../../styles/vault.css'

/**
 * Checks: the free check first, because that is what someone opening "Checks" came to do. Under it
 * every agent check an Algorand account paid for, each with its receipt, and how to connect an agent
 * that pays for its own.
 *
 * The addresses come from the signed-in person's own linked wallets. Payers are public on
 * the network, so any address can also be pasted and read; nothing here needs a key.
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
  pay_check: 'Should I pay this address?',
}

const MCP_COMMAND = 'claude mcp add a-identity-trust \\\n  -e A_IDENTITY_ALGORAND_MNEMONIC="your 25 words" \\\n  -e A_IDENTITY_MAX_USD_PER_CALL=10 \\\n  -- npx -y @a-identity/trust-mcp'

const shortAddr = (a: string) => `${a.slice(0, 6)}...${a.slice(-4)}`

export default function Checks() {
  const [addresses, setAddresses] = useState<string[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [input, setInput] = useState('')
  /** The other field of the page: someone to check, answered on /check. */
  const [ask, setAsk] = useState('')
  const navigate = useNavigate()
  const [data, setData] = useState<Receipts | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [walletsRead, setWalletsRead] = useState<'no' | 'yes' | 'failed'>('no')

  // The signed-in person's Algorand addresses: the one they signed in with, then any linked.
  useEffect(() => {
    let alive = true
    apiFetch('/api/user/wallets', { headers: authHeaders() })
      .then(async (res) => {
        // A guest has no wallets to list, and the server says so with a 401 or a 403. Any other
        // refusal is a read that failed, and "none is linked" would not be true then.
        if (res.status === 401 || res.status === 403) return {} as WalletListing
        const listing = await readJson<WalletListing | null>(res)
        if (!res.ok || !listing || !Array.isArray(listing.wallets)) throw new Error('unread')
        return listing
      })
      .then((listing) => {
        if (!alive) return
        const found = [
          ...(listing.session?.ecosystem === 'algorand' ? [listing.session.address] : []),
          ...(listing.wallets ?? []).filter((w) => w.ecosystem === 'algorand').map((w) => w.address),
        ]
        const unique = [...new Set(found)]
        setAddresses(unique)
        setSelected((cur) => cur ?? unique[0] ?? null)
        setWalletsRead('yes')
        noteRead('wallets', true)
      })
      .catch(() => {
        // Pasting an address still works, and the page says what it could not read.
        if (!alive) return
        setWalletsRead('failed')
        noteRead('wallets', false)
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
      const body = await readJson<Receipts | null>(res)
      if (res.status === 400) setError('That is not an Algorand address.')
      else if (!res.ok || !body || !Array.isArray(body.receipts) || typeof body.payer !== 'string') throw new Error('unread')
      setData(res.ok ? body : null)
      noteRead('receipts', true)
    } catch {
      setData(null)
      noteRead('receipts', false)
      setError('The receipts could not be read just now. This says nothing about whether there are any. Choose the address again to ask once more.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (selected) void load(selected)
  }, [selected, load])

  /** The same address again is a second try, which a state change alone would not start. */
  const show = (addr: string) => {
    if (addr === selected) void load(addr)
    else setSelected(addr)
  }

  const onLookup = (e: FormEvent) => {
    e.preventDefault()
    const addr = input.trim().toUpperCase()
    if (!ALGORAND_ADDRESS.test(addr)) {
      setFieldError('Paste a 58-character Algorand address.')
      return
    }
    setFieldError(null)
    show(addr)
  }

  const last = data?.receipts[0]
  const count = data?.count ?? 0

  /** One field for any address. It stands in the wide block while nothing is chosen, and beside the slip after that. */
  const whose = (
    <>
      {addresses.length > 0 ? (
        <div className="mt-5 flex flex-wrap gap-2">
          {addresses.map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={selected === a}
              title={a}
              onClick={() => show(a)}
              className={cn(
                'min-h-11 rounded-full px-4 font-mono text-small transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
                selected === a ? 'bg-foreground text-background' : 'bg-foreground/[0.1] hover:bg-foreground/[0.18]',
              )}
            >
              {shortAddr(a)}
            </button>
          ))}
        </div>
      ) : (
        <p className="mt-3 max-w-[44ch] text-body text-foreground/80">
          {walletsRead === 'yes'
            ? 'No Algorand wallet is linked to this account. Link one in your profile, or paste any address. Nothing here needs a key.'
            : walletsRead === 'failed'
              ? 'We could not read the wallets of your account just now. You can paste any address. Nothing here needs a key.'
              : 'Reading the wallets of your account.'}
        </p>
      )}
      <AddressField
        id="checks-address"
        className="mt-6"
        label="Any Algorand address"
        hint={<span role={fieldError ? 'alert' : undefined}>{fieldError ?? 'Payments on Algorand are public, so you can read any address.'}</span>}
        placeholder="58 characters"
        button="Show"
        busy={loading}
        busyLabel="Reading"
        value={input}
        onChange={setInput}
        onSubmit={onLookup}
      />
      {walletsRead === 'yes' && addresses.length === 0 && (
        <TextLink to="/app/profile" className="mt-3 min-h-11">
          Link an Algorand wallet
        </TextLink>
      )}
    </>
  )

  return (
    <AppPage
      tone="ink"
      title="Checks"
      description="Check who gets the money before you pay. Further down are the checks your account paid for on Algorand. Paid checks on other networks are not listed here."
    >
      <Panel tone="lilac" className="min-w-0">
        <div className="grid gap-x-[var(--gap)] gap-y-6 lg:grid-cols-2">
          <div className="min-w-0">
            <DisplayHeading as="h2" className="max-w-[14ch]">
              Check one before you pay
            </DisplayHeading>
            <p className="mt-4 max-w-[44ch] text-body text-foreground/80">Paste who is about to get the money. You get an answer and its reason, free and with no account.</p>
          </div>
          <div className="min-w-0 self-end">
            <AddressField
              id="checks-ask"
              action="/check"
              label="Address, agent number or payment link"
              hint="It reads Arbitrum One. The next page has the other networks."
              value={ask}
              onChange={setAsk}
              onSubmit={(e) => {
                e.preventDefault()
                navigate(ask.trim() ? `/check?q=${encodeURIComponent(ask.trim())}` : '/check')
              }}
            />
            <TextLink to="/check/algorand" className="mt-3 min-h-11">
              Prices and a free try
            </TextLink>
          </div>
        </div>
      </Panel>

      {!selected ? (
        <Panel tone="ink" padding="none" className="overflow-hidden">
          <div className="grid gap-x-[var(--gap)] gap-y-8 lg:grid-cols-12">
            <div className="relative z-10 min-w-0 px-6 pt-7 sm:px-8 sm:pt-10 lg:col-span-7 lg:pb-10">
              <DisplayHeading as="h2">
                Checks paid on Algorand
              </DisplayHeading>
              {whose}
            </div>
            <div className="mx-auto w-full max-w-[420px] self-end px-6 lg:col-span-5 lg:max-w-none lg:pl-0 lg:pr-8">
              <StandingObject name="record" size={0.86} eager decorative sizes="(min-width: 1024px) 720px, 130vw" />
            </div>
          </div>
          <Rail height={16} />
        </Panel>
      ) : (
        <section aria-labelledby="paid-title">
          <DisplayHeading size="title" as="h2" id="paid-title">
            Checks paid on Algorand
          </DisplayHeading>
        <div className="mt-6 grid items-start gap-[var(--gap)] xl:grid-cols-12">
          {/* The slip: one strip of paper, one line per check, the total where a till prints it. */}
          <section aria-live="polite" aria-busy={loading} className="min-w-0 xl:col-span-7">
            {error ? (
              <Notice tone="careful" title="No receipts to show">
                {error}
              </Notice>
            ) : loading || !data ? (
              <div className="receipt-slip bg-card px-6 pb-14 pt-8 sm:px-8">
                <span className="sr-only">Reading the receipts</span>
                <Skeleton className="h-7 w-48" />
                <Skeleton className="mt-8 h-6 w-full" />
                <Skeleton className="mt-6 h-6 w-full" />
                <Skeleton className="mt-6 h-6 w-2/3" />
              </div>
            ) : data.receipts.length > 0 ? (
              <div key={data.payer} className="receipt-slip slip-out bg-card px-6 pb-14 pt-8 sm:px-8">
                <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                  <h2 className="text-title font-semibold">{count === 1 ? '1 check paid' : `${count} checks paid`}</h2>
                  {last && <p className="text-small text-foreground/75">last one {ago(last.ts)}</p>}
                </div>
                <p className="mt-1 text-small text-foreground/75">
                  by <span className="font-mono">{shortAddr(data.payer)}</span>
                </p>
                <ul className="mt-6 border-t border-border">
                  {data.receipts.map((r) => (
                    <li key={r.tx ?? r.ts} title={r.tool} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-5 border-b border-border py-4">
                      <span className="text-body font-medium leading-snug">{ASKED[r.tool] ?? r.tool}</span>
                      <span className="justify-self-end text-body font-semibold tabular-nums">{usdc(r.amountUsd)}</span>
                      <span className="mt-0.5 text-small text-foreground/75">
                        {ago(r.ts)}
                      </span>
                      {r.explorerUrl && (
                        <TextLink href={r.explorerUrl} className="justify-self-end" title="The payment on Algorand's public record">
                          Receipt
                        </TextLink>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="flex items-baseline justify-between gap-5 pt-6">
                  <span className="text-body text-foreground/80">Total</span>
                  <span className="text-section font-semibold tabular-nums">{usdc(data.totalUsd)}</span>
                </p>
              </div>
            ) : (
              <Panel>
                <EmptyState title="No paid checks from this account yet">Connect your agent, and its first check shows up here.</EmptyState>
              </Panel>
            )}
          </section>

          {/* Whose checks: the linked addresses as one press each, plus any address pasted in. */}
          <Panel tone="ink" className="min-w-0 xl:col-span-5">
            <DisplayHeading size="title" as="h2">
              Whose checks
            </DisplayHeading>
            {whose}
          </Panel>
        </div>
        </section>
      )}

      <div className="rise min-w-0">
        <CodeBlock title="Connect your agent" note="It pays for its checks on Algorand from its own account, and never above its limit" code={MCP_COMMAND} />
      </div>
    </AppPage>
  )
}
