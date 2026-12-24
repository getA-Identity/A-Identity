/**
 * The Stellar policy vaults, as the ledger has them right now.
 *
 * A public read: GET /api/stellar/vaults re-reads each vault's own state from Soroban on
 * every load, so this block is live rather than a copy of what we once deployed. A network
 * the RPC could not answer says so, with the reason, instead of rendering an empty row.
 *
 * Soroban contract state expires, so each row also carries its TTL: the ledger the vault
 * stays live until, and roughly when it would archive if nobody bumps it.
 *
 * Each row also says WHOSE vault it is: the registry slot it fills (flagship, wallet-owned,
 * device passkey, or the 2026-09-19 rehearsal) and the owner and operator read live. A
 * rehearsal row is marked as one in the row itself, because a reviewer scanning for owner
 * evidence should not have to open a ledger to learn that a software key signed it. The
 * role fields are newer than this endpoint; on a backend without them the row falls back to
 * its plain label and claims no role.
 *
 * A row is one line: whose vault, which network, what it holds. Anything a reader must not miss
 * (it is frozen, it could not be read, it has lapsed) stays on the line; the rest opens.
 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiFetch } from '../../lib/api'
import { ago } from '../../lib/format'
import { Fold, Folds } from '../site/Fold'
import { Notice } from '../site/Notice'
import { cn } from '../../lib/utils'
import { Chip, Fact, OutLink, linkClass } from './parts'

type VaultLive = { reachable: boolean; ledger?: number; checkedAt?: string; reason?: string }

type VaultRole = 'flagship' | 'wallet-owned' | 'device-passkey' | 'rehearsal'

type VaultOnChain = {
  owner?: string
  operator?: string
  token?: string
  decimals?: number
  dailyCapUsd?: number
  autoApproveUsd?: number
  spentTodayUsd?: number
  balanceUsd?: number
  frozen?: boolean
  allowlistEnabled?: boolean
  sessionKeyExpiry?: number
}

type VaultTtl = { liveUntilLedger?: number; remainingLedgers?: number; approxDays?: number; archivesAround?: string }

type StellarVaultRow = {
  chain: string
  caip2: string
  network: 'pubnet' | 'testnet'
  status: string
  contract: string
  explorerUrl: string | null
  live: VaultLive
  state?: VaultOnChain
  ttl?: VaultTtl
  /** What kind of key owns it: a passkey smart account (C...) or a plain account (G...).
   *  Absent on an older backend, which is why nothing is inferred from the address. */
  ownerKind?: 'smart-account' | 'account' | null
  /** What this row is in words, e.g. "flagship vault". */
  label?: string
  /** The registry slot, once the backend serves it. Undefined on an older backend. */
  role?: VaultRole
  roleLabel?: string
  /** Set when the instance entry has lapsed; the text says what that means. */
  archived?: string
}

type StellarVaultsResponse = { checkedAt: string; vaults: StellarVaultRow[] }

type Tone = 'ok' | 'warn' | 'danger' | 'muted'

const usd = (n: number | undefined, digits = 2): string => (typeof n === 'number' ? `$${n.toFixed(digits)}` : '-')

/** "Nov 4, 2026" from whatever date string the backend sent; the raw string if it is not one. */
function archiveDate(value: string | undefined): string | null {
  if (!value) return null
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function shortId(id: string): string {
  return id.length > 16 ? `${id.slice(0, 8)}...${id.slice(-6)}` : id
}

const ROLE_CHIP: Record<VaultRole, { tone: Tone; text: string }> = {
  flagship: { tone: 'muted', text: 'flagship' },
  'wallet-owned': { tone: 'ok', text: 'wallet-owned' },
  'device-passkey': { tone: 'ok', text: 'device passkey' },
  rehearsal: { tone: 'warn', text: 'rehearsal' },
}

/** Session key expiry in words. 0 is "no bound at all", never a date in 1970. */
function sessionExpiry(expiry: number | undefined, nowMs: number): string {
  if (typeof expiry !== 'number') return '-'
  if (expiry === 0) return 'none set'
  const day = new Date(expiry * 1000).toISOString().slice(0, 10)
  return expiry * 1000 <= nowMs ? `expired ${day}` : `until ${day}`
}

/** "2026-10-02 14:03 UTC": the read stamp in one zone for every reader. */
function utcStamp(iso: string | undefined): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

/**
 * One row per Stellar network. `heading` and `caption` are supplied by whoever mounts it,
 * because the same block introduces itself differently on a public proof page and inside
 * the console.
 */
export default function StellarVaultsLive({
  heading,
  caption,
  className = '',
}: {
  heading?: string
  caption?: string
  className?: string
}) {
  const [data, setData] = useState<StellarVaultsResponse | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    apiFetch('/api/stellar/vaults')
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const j = (await res.json()) as StellarVaultsResponse
        if (active) setData(j)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [])

  const vaults = data?.vaults ?? []

  return (
    <div className={className}>
      {heading && <h2 className="text-sub font-semibold">{heading}</h2>}
      {caption && <p className="mt-1.5 text-body leading-relaxed text-foreground/75">{caption}</p>}

      {!data && !failed && <p className={cn('border-y border-border py-6 text-body text-foreground/75', (heading || caption) && 'mt-4')}>The vaults load live from GET /api/stellar/vaults.</p>}

      {failed && (
        <Notice tone="careful" className={heading || caption ? 'mt-4' : undefined}>
          Could not read the Stellar vaults right now. Our server may be waking up; reload in a moment.
        </Notice>
      )}

      {data && vaults.length === 0 && <p className="text-body text-foreground/75">No Stellar vault is published yet.</p>}

      {vaults.length > 0 && (
        <Folds className={heading || caption ? 'mt-4' : undefined}>
          {vaults.map((v) => {
            const s = v.state
            const archives = archiveDate(v.ttl?.archivesAround)
            const role = v.role ? ROLE_CHIP[v.role] : undefined
            const stamp = utcStamp(v.live.checkedAt)
            return (
              <Fold
                key={v.caip2 + v.contract}
                size="sm"
                className="[&>summary]:min-h-[84px] [&>summary]:py-2"
                aside={
                  v.live.reachable && typeof s?.balanceUsd === 'number' ? (
                    <span className="block text-right">
                      <span className="block text-sub font-semibold tabular-nums text-foreground">{usd(s.balanceUsd)}</span>
                      balance
                    </span>
                  ) : undefined
                }
                title={
                  <>
                    <span className="block first-letter:uppercase">{role?.text ?? v.label ?? 'vault'}</span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-2">
                      <Chip tone={v.network === 'pubnet' ? 'ok' : 'warn'}>{v.network === 'pubnet' ? 'pubnet, real money' : 'testnet'}</Chip>
                      {v.live.reachable ? s?.frozen ? <Chip tone="danger">frozen</Chip> : <Chip tone="muted">not frozen</Chip> : <Chip tone="warn">could not be read</Chip>}
                      {v.archived && <Chip tone="warn">lapsed record</Chip>}
                    </span>
                  </>
                }
              >
                <p className={v.role === 'rehearsal' ? 'text-warn' : undefined}>{v.roleLabel ?? v.label}</p>
                {v.archived && <p className="mt-3 text-warn">{v.archived}</p>}
                {!(v.live.reachable && s) && <p className="mt-3">{v.live.reason ?? 'The RPC did not answer, so this row has no live state to show.'}</p>}

                <dl className="mt-3">
                  <Fact label="Contract">{v.explorerUrl ? <OutLink href={v.explorerUrl}>{shortId(v.contract)}</OutLink> : <span className="font-mono">{shortId(v.contract)}</span>}</Fact>
                  {v.live.reachable && s && (
                    <>
                      <Fact label="Daily cap">{usd(s.dailyCapUsd)}</Fact>
                      <Fact label="Per payment">{usd(s.autoApproveUsd)}</Fact>
                      <Fact label="Spent today">{usd(s.spentTodayUsd)}</Fact>
                      <Fact label="Balance">{usd(s.balanceUsd)}</Fact>
                      <Fact label="Allowlist">{s.allowlistEnabled === undefined ? '-' : s.allowlistEnabled ? 'enforced' : 'not enforced'}</Fact>
                      <Fact label="Session key">{sessionExpiry(s.sessionKeyExpiry, Date.now())}</Fact>
                      <Fact label="Owner">
                        <span className="font-mono">{s.owner ?? '-'}</span>
                        {v.ownerKind === 'smart-account' && ', a smart account'}
                      </Fact>
                      <Fact label="Operator">
                        <span className="font-mono">{s.operator ?? '-'}</span>
                      </Fact>
                    </>
                  )}
                  {archives && (
                    <Fact label="Archives around">
                      {archives}
                      {typeof v.ttl?.approxDays === 'number' ? ` (~${v.ttl.approxDays} days)` : ''}
                      {typeof v.live.ledger === 'number' ? `, read at ledger ${v.live.ledger}` : ''}
                    </Fact>
                  )}
                  {stamp && (
                    <Fact label="Read">
                      {v.live.reachable
                        ? `${stamp} (${ago(v.live.checkedAt as string)})${typeof v.live.ledger === 'number' ? `, at ledger ${v.live.ledger}` : ''}`
                        : `Tried ${stamp} and failed, so no value is shown rather than an old one.`}
                    </Fact>
                  )}
                </dl>

                {/* A vault a passkey owns is one anyone can make for themselves, so the row
                    that shows one links the page where they do it. */}
                {v.ownerKind === 'smart-account' && (
                  <p className="mt-4">
                    <Link to="/stellar" className={linkClass}>
                      Make one of these with your own passkey
                    </Link>
                  </p>
                )}
              </Fold>
            )
          })}
        </Folds>
      )}
    </div>
  )
}
