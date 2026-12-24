import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, QrCode, Wallet, X } from 'lucide-react'
import type { Chain } from '../../../lib/chains'
import { Notice } from '../../site/Notice'
import { Button } from '../../ui/button'
import { useFocusTrap } from '../../../hooks/useFocusTrap'
import {
  connectWalletConnect,
  currentEvmWallet,
  ensureEvmChain,
  getInjectedWallets,
  refreshInjectedWallets,
  rememberEvmWallet,
  setConnectedProvider,
  walletConnectEnabled,
  walletErrorText,
  type Eip1193,
  type EvmWallet,
  type WalletOption,
} from '../../../lib/wallets'

/**
 * Paying from an EVM wallet, in one call.
 *
 *   const payer = useEvmPayer()
 *   const { provider, from } = await payer.prepare(CHAIN_BY_ID.arc)
 *   ...render {payer.picker} somewhere in the component
 *
 * `prepare` settles which wallet pays (the one already chosen, the only one installed, or a
 * pick from a short list), connects it, and puts it on the chain, adding the chain first
 * when the wallet has never seen it. What the sign-in wallet is does not matter: someone
 * signed in with Freighter still pays an Arc call from the EVM wallet they pick here.
 */

export type PayStep = 'idle' | 'choosing' | 'connecting' | 'switching' | 'ready'

export function useEvmPayer() {
  const [wallet, setWallet] = useState<EvmWallet | null>(() => currentEvmWallet())
  const [step, setStep] = useState<PayStep>('idle')
  const [pickerOpen, setPickerOpen] = useState(false)
  const target = useRef<Chain | null>(null)
  const pending = useRef<{ resolve: (w: EvmWallet) => void; reject: (e: Error) => void } | null>(null)

  const choose = useCallback(
    () =>
      new Promise<EvmWallet>((resolve, reject) => {
        pending.current = { resolve, reject }
        setPickerOpen(true)
      }),
    [],
  )

  const onPicked = useCallback((w: EvmWallet) => {
    setWallet(w)
    setPickerOpen(false)
    pending.current?.resolve(w)
    pending.current = null
  }, [])

  const onClose = useCallback(() => {
    setPickerOpen(false)
    pending.current?.reject(new Error('No wallet chosen.'))
    pending.current = null
  }, [])

  const prepare = useCallback(
    async (chain: Chain): Promise<{ provider: Eip1193; from: string; wallet: EvmWallet }> => {
      // The chain this payment is for, so a WalletConnect session asks the phone wallet for it.
      target.current = chain
      try {
        let w = wallet ?? currentEvmWallet()
        if (!w) {
          setStep('choosing')
          w = await choose()
        }
        setStep('connecting')
        let accounts: string[]
        try {
          accounts = (await w.provider.request({ method: 'eth_requestAccounts' })) as string[]
        } catch (e) {
          throw new Error(walletErrorText(e, `connect ${w.name}`))
        }
        const from = accounts?.[0]
        if (!from) throw new Error(`${w.name} returned no account. Unlock it, then try again.`)
        setStep('switching')
        await ensureEvmChain(w.provider, chain)
        setStep('ready')
        setWallet(w)
        return { provider: w.provider, from, wallet: w }
      } catch (e) {
        setStep('idle')
        throw e
      }
    },
    [wallet, choose],
  )

  /** Pick a different wallet for the next payment. */
  const change = useCallback(() => {
    setConnectedProvider(null)
    void choose().catch(() => undefined)
  }, [choose])

  const picker = <PayWalletPicker open={pickerOpen} chain={target.current} onPicked={onPicked} onClose={onClose} />

  return { wallet, step, prepare, change, picker, close: onClose }
}

/** The button text for a payment's wallet step. */
export function payStepLabel(step: PayStep, chainName: string, walletName?: string): string {
  if (step === 'choosing') return 'Pick a wallet...'
  if (step === 'connecting') return `Connecting ${walletName ?? 'your wallet'}...`
  if (step === 'switching') return `Switching to ${chainName}...`
  return 'Preparing...'
}

/** One flat list of the EVM wallets in this browser, plus WalletConnect when configured. */
function PayWalletPicker({ open, chain, onPicked, onClose }: { open: boolean; chain?: Chain | null; onPicked: (w: EvmWallet) => void; onClose: () => void }) {
  const [wallets, setWallets] = useState<WalletOption[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The keyboard stays in the window, Escape closes it, and the focus goes back to the pay button.
  const panel = useRef<HTMLDivElement>(null)
  useFocusTrap(open, panel, { onClose })

  useEffect(() => {
    if (!open) return
    setError(null)
    setBusy(null)
    refreshInjectedWallets()
    setWallets(getInjectedWallets())
    // Extensions announce a beat late; read again before calling anything "not installed".
    const t = setTimeout(() => setWallets(getInjectedWallets()), 200)
    return () => clearTimeout(t)
  }, [open])

  if (!open) return null

  const pickInjected = (w: WalletOption) => {
    if (!w.provider) {
      setError(`${w.name} exposed no provider. Unlock it, then try again.`)
      return
    }
    onPicked(rememberEvmWallet({ ...w, provider: w.provider }))
  }

  const pickWalletConnect = async () => {
    setBusy('walletconnect')
    setError(null)
    try {
      const provider = await connectWalletConnect(chain ?? undefined)
      setConnectedProvider(provider, { name: 'WalletConnect' })
      onPicked({ provider, name: 'WalletConnect' })
    } catch (e) {
      setError(walletErrorText(e, 'connect a phone wallet'))
    } finally {
      setBusy(null)
    }
  }

  const row =
    'flex min-h-14 items-center gap-4 rounded-card px-3 py-2 text-left text-body font-medium transition-colors duration-150 hover:bg-foreground/[0.06] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'
  return (
    <div className="fixed inset-0 z-50 grid place-items-center cn-scrim bg-[rgb(15_26_38/0.6)] p-4" onClick={onClose}>
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pay-wallet-title"
        className="cn-pop-in w-full max-w-sm rounded-panel bg-card p-3 focus:outline-hidden shadow-[0_24px_60px_-20px_rgba(15,26,38,0.55)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 pb-3 pl-3 pt-3">
          <div>
            <h3 id="pay-wallet-title" className="text-title font-semibold">
              Pay with
            </h3>
            <p className="mt-1 text-body text-foreground/75">Pick the EVM wallet to pay from.</p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X size={20} aria-hidden="true" />
          </Button>
        </div>
        <div className="flex flex-col gap-1">
          {error && (
            <Notice tone="stop" role="alert" className="mb-2">
              {error}
            </Notice>
          )}
          {wallets.map((w) => (
            <button key={w.id} type="button" onClick={() => pickInjected(w)} disabled={busy !== null} className={row}>
              <span className="grid h-9 w-9 shrink-0 place-items-center">
                {w.icon ? <img src={w.icon} alt="" className="h-8 w-8 object-contain" /> : <Wallet size={22} aria-hidden="true" className="text-foreground/75" />}
              </span>
              {w.name}
            </button>
          ))}
          {walletConnectEnabled() && (
            <button type="button" onClick={() => void pickWalletConnect()} disabled={busy !== null} className={row}>
              <span className="grid h-9 w-9 shrink-0 place-items-center">
                {busy === 'walletconnect' ? <Loader2 size={22} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <QrCode size={22} aria-hidden="true" className="text-foreground/75" />}
              </span>
              Phone wallet (WalletConnect)
            </button>
          )}
          {wallets.length === 0 && !walletConnectEnabled() && (
            <p className="px-3 pb-4 pt-1 text-body text-foreground/80">No EVM wallet in this browser. Install Rabby or MetaMask, then reload.</p>
          )}
        </div>
      </div>
    </div>
  )
}
