import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Loader2 } from 'lucide-react'
import ChainLogo from '../ChainLogo'
import TextLink from '../TextLink'
import { Notice } from '../../site/Notice'
import { Tag } from '../../site/Tag'
import { Button } from '../../ui/button'
import { DisplayHeading } from '../../ui/display'
import { Panel } from '../../ui/panel'
import { Skeleton } from '../../ui/skeleton'
import { cn } from '../../../lib/utils'
import { currentEvmWallet, ensureEvmChain, EVM_WALLET_CHAINS, getConnectedProvider, walletErrorText } from '../../../lib/wallets'
import WalletModal from '../../auth/WalletModal'
import { apiFetch, readJson } from '../../../lib/api'
import { BACKEND_UNREACHABLE } from '../../../lib/mcpBase'
import { CHAIN_BY_ID, CHAINS, type Chain } from '../../../lib/chains'
import { networkMarks, shortAddress, type Ecosystem } from '../../../lib/wallet/types'
import { authHeaders, type CircleAgentWalletMark, type LinkedWalletRow } from '../../../store/auth'
import { useWallets } from '../../../store/wallets'

/**
 * The wallets that belong to this account, across chain families.
 *
 * Two kinds, kept apart on purpose: the wallet the session IS (when you signed in with
 * one), and wallets you LINKED afterwards by signing a nonce with each. Both are proofs
 * of control; neither is custody. The console never holds a key, so this list is what
 * the account can be reached at, not what it can spend.
 */
const jsonHeaders = () => ({ 'Content-Type': 'application/json', ...authHeaders() })

type Listing = { session: { ecosystem: Ecosystem; address: string } | null; wallets: LinkedWalletRow[]; sessionCircleAgentWallet?: CircleAgentWalletMark | null }

/** Where a person can look an address up, per chain family. */
function explorerFor(ecosystem: Ecosystem, address: string): string | null {
  if (ecosystem === 'stellar') {
    const base = CHAIN_BY_ID.stellar.explorer
    return base ? `${base.replace(/\/$/, '')}/account/${address}` : null
  }
  if (ecosystem === 'algorand') {
    const base = CHAIN_BY_ID.algorand.explorer
    return base ? `${base.replace(/\/$/, '')}/account/${address}` : null
  }
  const base = (CHAINS.find((c) => c.id === 'base') ?? CHAINS.find((c) => c.evmCompatible && c.status === 'live'))?.explorer
  return base ? `${base.replace(/\/$/, '')}/address/${address}` : null
}

export default function LinkedWallets({ isGuest }: { isGuest: boolean }) {
  const connected = useWallets((s) => s.connected)
  const [listing, setListing] = useState<Listing | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  /** The network the connected EVM wallet is on right now, read from the wallet itself. */
  const [evmChainId, setEvmChainId] = useState<number | null>(null)
  const [switching, setSwitching] = useState<string | null>(null)

  const evmConnected = connected.evm?.address ?? null
  useEffect(() => {
    const eth = getConnectedProvider()
    if (!evmConnected || !eth) {
      setEvmChainId(null)
      return
    }
    let alive = true
    const read = () =>
      eth.request({ method: 'eth_chainId' })
        .then((hex) => alive && setEvmChainId(typeof hex === 'string' ? parseInt(hex, 16) : null))
        .catch(() => alive && setEvmChainId(null))
    void read()
    // Wallets announce network changes; keep the chip honest when the person switches inside the extension.
    const on = (eth as { on?: (ev: string, cb: (v: unknown) => void) => void }).on
    const off = (eth as { removeListener?: (ev: string, cb: (v: unknown) => void) => void }).removeListener
    const handler = () => void read()
    on?.('chainChanged', handler)
    return () => {
      alive = false
      off?.('chainChanged', handler)
    }
  }, [evmConnected])

  const switchTo = async (chain: Chain) => {
    // The wallet chosen before, even after a reload, so switching does not ask to link again.
    const eth = getConnectedProvider() ?? currentEvmWallet()?.provider
    if (!eth) {
      setError('Link a wallet that works on this network first, then switch it from here.')
      return
    }
    setSwitching(chain.id)
    setError(null)
    setNote(null)
    try {
      await ensureEvmChain(eth, chain)
      setEvmChainId(chain.chainId)
      setNote(`Wallet switched to ${chain.name}.`)
    } catch (e) {
      setError(walletErrorText(e, `switch to ${chain.name}`))
    } finally {
      setSwitching(null)
    }
  }

  const load = useCallback(async () => {
    try {
      const res = await apiFetch('/api/user/wallets', { headers: authHeaders() })
      const data = await readJson<Partial<Listing> | null>(res)
      // Without a list in it an answer says nothing, least of all that there is no wallet.
      if (!res.ok || !data || !Array.isArray(data.wallets)) {
        setError('Your wallets could not be read just now. This does not mean that you have none. Try again in a moment.')
        return
      }
      setListing({ session: data.session ?? null, wallets: data.wallets, sessionCircleAgentWallet: data.sessionCircleAgentWallet ?? null })
      setError(null)
    } catch {
      setError(BACKEND_UNREACHABLE)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const unlink = async (address: string) => {
    setBusy(address)
    setError(null)
    setNote(null)
    try {
      const res = await apiFetch('/api/user/wallets/unlink', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify({ address }) })
      const data = await readJson<{ wallets?: LinkedWalletRow[]; removed?: boolean; error?: string }>(res)
      if (!res.ok) {
        setError(data.error ?? 'Could not unlink the wallet.')
        return
      }
      setListing((l) => (l ? { ...l, wallets: data.wallets ?? [] } : l))
      setNote(data.removed ? `${shortAddress(address)} unlinked.` : 'That wallet was not linked.')
    } catch {
      setError(BACKEND_UNREACHABLE)
    } finally {
      setBusy(null)
    }
  }

  const rows: { ecosystem: Ecosystem; address: string; label: string; linkedAt?: string; session: boolean; circle?: CircleAgentWalletMark | null }[] = []
  if (listing?.session) rows.push({ ...listing.session, label: 'Signed in with this wallet', session: true, circle: listing.sessionCircleAgentWallet ?? null })
  for (const w of listing?.wallets ?? []) rows.push({ ecosystem: w.ecosystem, address: w.address, label: w.wallet ?? 'Linked by signature', linkedAt: w.linkedAt, session: false, circle: w.circleAgentWallet ?? null })

  return (
    <Panel>
      <WalletModal
        open={pickerOpen}
        mode="link"
        onClose={() => setPickerOpen(false)}
        onConnected={(r) => {
          setPickerOpen(false)
          setNote(r?.note ?? 'Wallet linked.')
          void load()
        }}
      />
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 max-w-[48ch]">
          <DisplayHeading size="title" as="h2">
            Wallets
          </DisplayHeading>
          <p className="mt-2 text-body text-foreground/80">
            Every wallet you proved is yours. Linking one signs a message. Nothing is sent, and no key leaves your wallet.
          </p>
        </div>
        {!isGuest && (
          <Button type="button" onClick={() => setPickerOpen(true)} disabled={busy !== null}>
            Link a wallet
          </Button>
        )}
      </div>

      {isGuest && (
        <Notice
          tone="careful"
          className="mt-5"
          title="A guest session cannot link wallets."
          action={
            <Button asChild variant="secondary">
              <Link to="/login">Sign in with a wallet or an email link</Link>
            </Button>
          }
        />
      )}

      <div className="mt-6 border-t border-border">
        {listing === null && !error && (
          <div className="py-5">
            <span className="sr-only">Reading your wallets</span>
            <Skeleton className="h-6 w-52" />
          </div>
        )}
        {listing !== null && rows.length === 0 && (
          <p className="py-5 text-body text-foreground/75">No wallet on this account yet. Link one to be reachable on its networks.</p>
        )}
        {rows.length > 0 && (
          <ul>
            {rows.map((r) => {
              const marks = networkMarks(r.ecosystem, CHAINS)
              const shown = marks.slice(0, 5)
              const extra = marks.length - shown.length
              const conn = connected[r.ecosystem]
              const live = conn?.address === r.address
              const explorer = explorerFor(r.ecosystem, r.address)
              return (
                <li key={`${r.ecosystem}:${r.address}`} className="border-b border-border py-5">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                    <div className="min-w-0 flex-1 basis-[220px]">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        {live && conn?.icon && <img src={conn.icon} alt="" className="h-6 w-6 rounded-md object-contain" />}
                        <span className="font-mono text-body font-medium" title={r.address}>
                          {shortAddress(r.address)}
                        </span>
                        {live && <Tag tone="live">Connected</Tag>}
                        {r.circle && (
                          <span
                            className="inline-flex min-h-7 items-center gap-1.5 rounded-full bg-foreground/[0.07] px-3 text-small font-medium text-foreground/80"
                            title={`Circle agent wallet: its owner signed on ${r.circle.attestedAt.slice(0, 10)} that Circle keeps spending limits for agent ${r.circle.agentName}. We checked the signature${r.circle.method === 'erc1271-signature' ? ' of the wallet' : ''}. We cannot see whether the limits are kept.`}
                          >
                            <CheckCircle2 size={15} aria-hidden="true" /> Circle agent wallet
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-small text-foreground/75">{r.label}</p>
                    </div>
                    <span className="flex shrink-0 items-center" role="img" title={marks.map((c) => c.shortName).join(', ')} aria-label={`Works on ${marks.map((c) => c.shortName).join(', ')}`}>
                      {shown.map((c, i) => (
                        <ChainLogo key={c.id} id={c.id} size={28} className={i > 0 ? '-ml-2 ring-2 ring-card' : 'ring-2 ring-card'} />
                      ))}
                      {extra > 0 && <span className="ml-2 text-small text-foreground/75">+{extra}</span>}
                    </span>
                    <span className="flex items-center gap-x-4">
                      {explorer && <TextLink href={explorer} className="min-h-11">Public record</TextLink>}
                      {!r.session && (
                        <Button type="button" variant="ghost" size="sm" onClick={() => unlink(r.address)} disabled={isGuest || busy !== null} aria-label={`Unlink ${shortAddress(r.address)}`} className="-mr-3">
                          {busy === r.address ? 'Unlinking...' : 'Unlink'}
                        </Button>
                      )}
                    </span>
                  </div>
                  {r.ecosystem === 'evm' && live && (
                    <div className="mt-4">
                      <p className="text-small text-foreground/75">
                        {evmChainId != null
                          ? `On ${EVM_WALLET_CHAINS.find((c) => c.chainId === evmChainId)?.shortName ?? `network ${evmChainId}`}. Switch to:`
                          : 'Switch its network to:'}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {EVM_WALLET_CHAINS.filter((c) => !c.testnet || c.id === 'arc').map((c) => {
                          const active = c.chainId === evmChainId
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => switchTo(c)}
                              disabled={switching !== null || active}
                              title={active ? `${c.name} (current)` : `Switch the wallet to ${c.name}`}
                              className={cn(
                                'inline-flex min-h-11 items-center gap-2 rounded-full pl-2.5 pr-4 text-small font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default',
                                active ? 'bg-foreground text-background' : 'bg-foreground/[0.07] hover:bg-foreground/[0.13]',
                              )}
                            >
                              {switching === c.id ? <Loader2 size={20} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <ChainLogo id={c.id} size={28} />}
                              {c.shortName}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <div aria-live="polite">
        {error && <p className="mt-4 text-body font-medium text-danger">{error}</p>}
        {!error && note && (
          <p className="mt-4 inline-flex items-center gap-2 text-body font-medium text-ok">
            <CheckCircle2 size={18} aria-hidden="true" /> {note}
          </p>
        )}
      </div>
    </Panel>
  )
}
