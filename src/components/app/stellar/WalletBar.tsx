/**
 * The Stellar wallet strip at the top of the vault page: connect, which account, which
 * network the WALLET reports, disconnect.
 *
 * The network shown is what the wallet says, read and never set. A wallet that cannot say
 * is labelled so, because owner signing is blocked for it further down. With no Stellar
 * wallet extension installed the strip says so and links to Freighter; the read panel below
 * works the same either way.
 *
 * Web wallets (Albedo, xBull) are offered as a separate, labelled choice, never as proof
 * that a wallet is installed: the kit reports them available in every browser, and neither
 * reports its network, so they can show who owns a vault but cannot sign owner calls here.
 */
import { useState } from 'react'
import { Loader2, RefreshCw, Wallet } from 'lucide-react'
import { isInstalledExtension, stellarNetworkLabel } from '../../../lib/stellar/kit'
import { FREIGHTER_URL, shortId } from '../../../lib/stellar/vault-read'
import { Button, buttonVariants } from '../../ui/button'
import { Chip, CopyButton } from './bits'
import { BLOCK, WALLET_ROW } from './look'
import type { StellarWalletState } from './useStellarWallet'

export default function WalletBar({ wallet }: { wallet: StellarWalletState }) {
  const [picking, setPicking] = useState(false)
  const { detect, wallets, signer, network, busy, error } = wallet
  const freighter = wallets.find((w) => /freighter/i.test(w.id) || /freighter/i.test(w.name))
  const installed = wallets.filter(isInstalledExtension)
  const web = wallets.filter((w) => w.web && w.isAvailable)
  const choices = [...installed, ...web]

  return (
    <section aria-label="Stellar wallet" className={signer || picking || error ? BLOCK : undefined}>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <div className="min-w-0 max-w-[68ch] flex-1 basis-[320px]">
          <h2 className={signer ? 'text-[19px] font-semibold tracking-[-0.018em]' : 'sr-only'}>
            {signer ? `${signer.walletName || 'Stellar wallet'} connected` : 'Stellar wallet'}
          </h2>
          {signer ? (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-foreground/75">
              <span className="font-mono text-[14px]" title={signer.address}>
                {shortId(signer.address)}
              </span>
              <CopyButton text={signer.address} label="Copy address" />
              {network === null ? (
                <Chip tone="muted">Reading network...</Chip>
              ) : !network.reported ? (
                <Chip tone="warn">Network not reported by this wallet</Chip>
              ) : network.network ? (
                <Chip tone={network.network === 'stellar:testnet' ? 'muted' : 'warn'}>
                  Wallet reports {stellarNetworkLabel(network.network)}
                </Chip>
              ) : (
                <Chip tone="warn">Wallet is on a network that is neither testnet nor pubnet</Chip>
              )}
              <button
                type="button"
                onClick={() => void wallet.recheckNetwork()}
                aria-label="Read the wallet's network again"
                title="Read the wallet's network again"
                className="-my-2 grid h-11 w-11 place-items-center rounded-full text-foreground/75 transition-colors duration-150 hover:bg-foreground/[0.07] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                <RefreshCw size={16} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <p className="text-[15px] leading-relaxed text-foreground/75">
              {detect === 'checking'
                ? 'Looking for Stellar wallets in this browser...'
                : detect === 'none'
                  ? 'No Stellar wallet extension is installed. Reading vaults works without one.'
                  : detect === 'failed'
                    ? 'Could not load the wallet list. Reading vaults works without it.'
                    : wallet.rememberedAddress
                      ? `${wallet.rememberedName ?? 'A wallet'} (${shortId(wallet.rememberedAddress)}) was connected earlier. Connect again to sign in this tab.`
                      : 'Optional. Connect to see whether you own a vault and to act on a testnet vault you own.'}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {signer ? (
            <Button variant="secondary" onClick={() => void wallet.disconnect()} disabled={busy}>
              Disconnect
            </Button>
          ) : detect === 'none' || detect === 'failed' ? (
            <>
              {detect === 'none' && web.length > 0 && (
                <Button variant="secondary" onClick={() => setPicking((v) => !v)} disabled={busy} aria-expanded={picking}>
                  {busy ? 'Waiting for the wallet...' : 'Use a web wallet'}
                </Button>
              )}
              <a href={freighter?.url || FREIGHTER_URL} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: 'inverse' })}>
                Install Freighter
              </a>
            </>
          ) : (
            <Button variant="inverse" onClick={() => setPicking((v) => !v)} disabled={busy || detect === 'checking'} aria-expanded={picking}>
              {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Wallet size={17} aria-hidden="true" />}
              {busy ? 'Waiting for the wallet...' : 'Connect wallet'}
            </Button>
          )}
        </div>
      </div>

      {/* The module picker: installed extensions, then web wallets labelled as such, with
          the kit's own names and icons. Wallets that are not installed are not listed. */}
      {picking && !signer && choices.length > 0 && (
        <ul className="mt-5 grid gap-2 sm:grid-cols-2" aria-label="Stellar wallets you can connect">
          {choices.map((w) => (
            <li key={w.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPicking(false)
                  void wallet.connect(w.id)
                }}
                className={WALLET_ROW}
              >
                {w.icon ? <img src={w.icon} alt="" className="h-6 w-6 rounded object-contain" /> : <Wallet size={18} aria-hidden="true" />}
                {w.name}
                {w.web && <Chip tone="muted">Web wallet</Chip>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {picking && !signer && web.length > 0 && (
        <p className="mt-4 max-w-[75ch] text-[15px] leading-relaxed text-foreground/75">
          A web wallet ({web.map((w) => w.name).join(', ')}) does not report which network it is on. Connecting one shows whether you
          own a vault; signing owner calls here needs a wallet that reports its network, such as Freighter.
        </p>
      )}

      {error && (
        <p role="alert" className="mt-4 text-[15px] font-medium text-danger">
          {error}
        </p>
      )}
    </section>
  )
}
