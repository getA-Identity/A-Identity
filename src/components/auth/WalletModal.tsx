import { useEffect, useMemo, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { ChevronDown, CircleAlert, Loader2, QrCode, Wallet, X } from 'lucide-react'
import { useAuth } from '../../store/auth'
import {
  connectWalletConnect,
  evmSigner,
  getInjectedWallets,
  refreshInjectedWallets,
  rememberEvmWallet,
  setConnectedProvider,
  walletConnectEnabled,
  type WalletOption,
} from '../../lib/wallets'
import { connectStellar, listStellarWallets, stellarWalletPresence, type StellarWalletInfo } from '../../lib/stellar/kit'
import { ALGORAND_WALLETS, connectAlgorand, type AlgorandWalletId } from '../../lib/algorand/wallet'
import { CHAINS } from '../../lib/chains'
import { networkMarks, type Ecosystem, type WalletSigner } from '../../lib/wallet/types'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { DUR, EASE_ENTER } from '../../lib/motion'
import { Button } from '../ui/button'
import { cn } from '../../lib/utils'
import ChainLogo from '../app/ChainLogo'

/**
 * The wallet picker: one list across every family with wallet sign-in (EVM, Stellar and
 * Algorand).
 *
 * Each row is a wallet; on its right sit the marks of the networks that wallet reaches,
 * which is the only chain information a person needs and the only one shown. Wallets
 * found in this browser come first, then phone and web wallets, each named for what it is,
 * and everything the kit knows but is not installed waits behind "More wallets". The same picker signs in and, in `link`
 * mode, attaches one more wallet to an account that is already signed in.
 */
export default function WalletModal({
  open,
  onClose,
  onConnected,
  mode = 'signin',
}: {
  open: boolean
  onClose: () => void
  onConnected: (result?: { note?: string }) => void
  mode?: 'signin' | 'link'
}) {
  const loginWithSigner = useAuth((s) => s.loginWithSigner)
  const linkWallet = useAuth((s) => s.linkWallet)
  const [evmWallets, setEvmWallets] = useState<WalletOption[]>([])
  const [stellarWallets, setStellarWallets] = useState<StellarWalletInfo[]>([])
  const [stellarReady, setStellarReady] = useState(false)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** Which attempt is current. A wallet that answers after the person cancelled, or after
   *  the timeout, is answering an attempt nobody is waiting for any more. */
  const attempt = useRef(0)

  useEffect(() => {
    if (!open) return
    setError(null)
    setMore(false)
    refreshInjectedWallets()
    setEvmWallets(getInjectedWallets())
    // Extensions announce themselves a beat late (EIP-6963 wallets and Freighter alike),
    // so both lists are read again after a moment before anything is called "not installed".
    const t1 = setTimeout(() => setEvmWallets(getInjectedWallets()), 150)
    let alive = true
    setStellarReady(false)
    const readStellar = () =>
      listStellarWallets()
        .then((list) => {
          if (!alive) return
          setStellarWallets(list)
          setStellarReady(true)
        })
        .catch(() => alive && setStellarReady(true))
    void readStellar()
    const t2 = setTimeout(() => void readStellar(), 1200)
    return () => {
      alive = false
      clearTimeout(t1)
      clearTimeout(t2)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onClose])

  // Escape stays with the listener above: it has to stop the key before the page behind reads it.
  const panel = useRef<HTMLDivElement>(null)
  useFocusTrap(open, panel)

  const rows = useMemo<PickerRow[]>(() => {
    const out: PickerRow[] = []
    for (const w of evmWallets) {
      out.push({
        id: `evm:${w.id}`, name: w.name, family: 'evm', icon: w.icon, status: 'detected',
        connect: async () => {
          if (!w.provider) throw new Error('This wallet did not answer.')
          // The wallet you sign in with is also the one later payments come from, until you change it.
          rememberEvmWallet({ ...w, provider: w.provider })
          return evmSigner(w.provider, { id: w.id, name: w.name, icon: w.icon })
        },
      })
    }
    for (const w of stellarWallets) {
      // Not w.isAvailable: the kit reports Albedo and xBull as available everywhere, because
      // they open their own site, so "available" would call them detected in an empty browser.
      const presence = stellarWalletPresence(w)
      out.push({
        id: `stellar:${w.id}`, name: w.name, family: 'stellar', icon: w.icon,
        status: presence === 'installed' ? 'detected' : presence,
        // The wallet module re-checks availability on connect, so a late announcer works.
        connect: () => connectStellar(w.id),
      })
    }
    if (walletConnectEnabled()) {
      out.push({
        id: 'evm:walletconnect', name: 'WalletConnect', family: 'evm', status: 'phone',
        connect: async () => {
          const provider = await connectWalletConnect()
          setConnectedProvider(provider, { name: 'WalletConnect' })
          return evmSigner(provider, { id: 'walletconnect', name: 'WalletConnect' })
        },
      })
    }
    for (const w of ALGORAND_WALLETS) {
      out.push({
        id: `algorand:${w.id}`, name: w.name, family: 'algorand', status: w.kind === 'mobile' ? 'phone' : 'missing',
        connect: () => connectAlgorand(w.id as AlgorandWalletId),
      })
    }
    return out
  }, [evmWallets, stellarWallets])

  const primary = rows.filter((r) => r.status !== 'missing')
  const rest = rows.filter((r) => r.status === 'missing')

  const cancel = () => {
    attempt.current += 1
    setBusy(null)
    setError(null)
  }

  const finish = async (row: PickerRow) => {
    const mine = ++attempt.current
    setBusy(row.id)
    setError(null)
    try {
      // A multi-chain extension (Trust Wallet, for one) can show its own "switch to your
      // Ethereum wallet" prompt and then never settle the request if that prompt is closed.
      // Nothing here can finish that prompt, so the wait is bounded and the person gets a
      // sentence and a way out instead of a spinner.
      const signer = await withDeadline(row.connect(), CONNECT_MS, `${row.name} did not answer. Open the extension, finish any prompt there (some wallets first ask you to switch to their Ethereum account), then try again.`)
      if (mine !== attempt.current) return
      if (mode === 'link') {
        const r = await withDeadline(linkWallet(signer), SIGN_MS, `${row.name} did not return a signature. Open the extension, approve or dismiss the request there, then try again.`)
        if (mine !== attempt.current) return
        onConnected({ note: r.note })
      } else {
        await withDeadline(loginWithSigner(signer), SIGN_MS, `${row.name} did not return a signature. Open the extension, approve or dismiss the request there, then try again.`)
        if (mine !== attempt.current) return
        onConnected()
      }
    } catch (e) {
      if (mine !== attempt.current) return
      setError(errorText(e, row.name))
    } finally {
      if (mine === attempt.current) setBusy(null)
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3 sm:p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
        >
          <motion.div
            ref={panel}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="wallet-modal-title"
            className="tone tone-cream relative flex max-h-[min(88vh,760px)] w-full max-w-[480px] flex-col overflow-hidden rounded-panel bg-card shadow-[0_32px_80px_-20px_rgba(0,0,0,0.55)] outline-hidden"
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: DUR.base, ease: EASE_ENTER }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pl-6 pr-4 pt-6 sm:pl-7 sm:pr-5">
              <div>
                <h2 id="wallet-modal-title" className="text-title font-semibold">
                  {mode === 'link' ? 'Link a wallet' : 'Connect a wallet'}
                </h2>
                <p className="mt-2 text-body leading-snug text-foreground/75">
                  {mode === 'link' ? 'Prove one more wallet is yours.' : 'Pick the wallet you already use.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                title="Close (Esc)"
                className="-mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-foreground/75 transition-colors duration-150 hover:bg-foreground/[0.08] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X size={19} aria-hidden="true" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 pt-4 sm:px-4">
              {/* Above the list, not below it: a refusal that renders under a long wallet list
                  scrolls out of view, and a person who just approved a signature in the
                  extension reads the silence as the link having quietly failed. */}
              {error && (
                <p role="alert" aria-live="assertive" className="mb-3 flex gap-2.5 rounded-card bg-danger/10 px-4 py-3.5 text-small font-medium leading-snug text-danger">
                  <CircleAlert size={18} aria-hidden="true" className="mt-px shrink-0" />
                  {error}
                </p>
              )}
              <div className="flex flex-col gap-0.5">
                {primary.length === 0 && (
                  <p className="px-3 py-4 text-body text-foreground/80">
                    {stellarReady
                      ? 'No wallet found in this browser. Install MetaMask, Freighter or Lute, or use a phone wallet.'
                      : 'Looking for wallets...'}
                  </p>
                )}
                {primary.map((r, i) => (
                  <WalletRow key={r.id} row={r} index={i} busy={busy} onPick={finish} />
                ))}

                {rest.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMore((m) => !m)}
                    aria-expanded={more}
                    className="mt-1 flex min-h-[52px] items-center justify-between rounded-card px-3 text-small font-medium text-foreground/75 transition-colors duration-150 hover:bg-foreground/[0.05] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <span>{more ? 'Fewer wallets' : `More wallets (${rest.length})`}</span>
                    <ChevronDown size={18} aria-hidden="true" className={`transition-transform duration-200 motion-reduce:transition-none ${more ? 'rotate-180' : ''}`} />
                  </button>
                )}
                {more && rest.map((r, i) => <WalletRow key={r.id} row={r} index={i} busy={busy} onPick={finish} />)}
              </div>

              {busy && (
                <div role="status" className="mt-3 flex items-center justify-between gap-3 rounded-card bg-foreground/[0.06] py-2.5 pl-4 pr-2.5 text-small leading-snug text-foreground/80">
                  <span>Waiting for your wallet. If it opened a prompt, finish it there.</span>
                  <Button type="button" variant="ghost" onClick={cancel} className="shrink-0">
                    Cancel
                  </Button>
                </div>
              )}
            </div>

            <div className="shrink-0 border-t border-border px-6 py-4 text-small leading-snug text-foreground/75 sm:px-7">
              You sign one message to prove the wallet is yours. No payment, no fee, and no key leaves your wallet.
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** How long a wallet gets to answer a connect request, and a signature request. */
const CONNECT_MS = 60_000
const SIGN_MS = 120_000

/** Race a wallet call against a deadline, so a prompt nobody can see cannot hang the picker. */
function withDeadline<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const deadline = new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([p, deadline]).finally(() => clearTimeout(timer))
}

type PickerRow = {
  id: string
  name: string
  family: Ecosystem
  icon?: string
  /** detected: installed here. phone: a mobile app over QR. web: a wallet that opens its own
   *  site, nothing to install. missing: known, not installed. */
  status: 'detected' | 'phone' | 'web' | 'missing'
  connect: () => Promise<WalletSigner>
}

function WalletRow({ row, index, busy, onPick }: { row: PickerRow; index: number; busy: string | null; onPick: (r: PickerRow) => void }) {
  const networks = networkMarks(row.family, CHAINS)
  const shown = networks.slice(0, 4)
  const extra = networks.length - shown.length
  const isBusy = busy === row.id
  return (
    <motion.button
      type="button"
      onClick={() => onPick(row)}
      disabled={!!busy}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DUR.base, delay: Math.min(index, 8) * 0.03, ease: EASE_ENTER }}
      className={cn(
        'flex min-h-16 w-full items-center gap-3.5 rounded-card px-3 py-2 text-left transition-colors duration-150 hover:bg-foreground/[0.05] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        isBusy ? 'bg-foreground/[0.05]' : 'disabled:opacity-50',
      )}
    >
      <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-card bg-foreground/[0.06]">
        {row.icon ? (
          <img src={row.icon} alt="" className="h-7 w-7 rounded-lg object-contain" />
        ) : row.status === 'phone' ? (
          <QrCode size={21} aria-hidden="true" className="text-foreground/75" />
        ) : (
          <Wallet size={21} aria-hidden="true" className="text-foreground/75" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium leading-tight">{row.name}</span>
        <span className="mt-1 flex items-center gap-1.5 text-small leading-tight text-foreground/75">
          {row.status === 'detected' && <span className="h-2 w-2 shrink-0 rounded-full bg-ok" aria-hidden="true" />}
          {row.status === 'detected'
            ? 'Detected in this browser'
            : row.status === 'phone'
              ? 'Phone app, scan a code'
              : row.status === 'web'
                ? 'Web wallet, opens its own site'
                : 'Not installed'}
        </span>
      </span>
      <span className="flex shrink-0 items-center" aria-label={`Works on ${networks.map((c) => c.shortName).join(', ')}`} title={networks.map((c) => c.shortName).join(', ')}>
        {isBusy ? (
          <Loader2 size={18} aria-hidden="true" className="animate-spin text-accent motion-reduce:animate-none" />
        ) : (
          <>
            {shown.map((c, i) => (
              <ChainLogo key={c.id} id={c.id} size={28} className={i > 0 ? '-ml-2 ring-2 ring-card' : 'ring-2 ring-card'} />
            ))}
            {extra > 0 && (
              <span className="ml-1.5 text-small text-foreground/75">
                +{extra}
              </span>
            )}
          </>
        )}
      </span>
    </motion.button>
  )
}

/**
 * One sentence from whatever a wallet threw. Wallet kits reject with plain objects
 * ({ code, message }), not Error instances, so the message is read from either.
 */
function errorText(e: unknown, wallet: string): string {
  const msg =
    e instanceof Error ? e.message
    : typeof e === 'string' ? e
    : e && typeof e === 'object' && 'message' in e && typeof (e as { message: unknown }).message === 'string' ? (e as { message: string }).message
    : ''
  if (/not connected|not installed|not available|not found/i.test(msg)) return `${wallet} was not found in this browser. Install it, unlock it, then try again.`
  if (/declin|reject|denied|cancel|closed/i.test(msg)) return `You declined in ${wallet}.`
  if (/switch|network|chain/i.test(msg) && !/signature/i.test(msg)) return `${wallet} asked to switch its active account or network. Do that inside the extension, then try again.`
  return msg || `${wallet}: connection failed.`
}
