/**
 * The EVM wallet strip at the top of the Arc vault page: connect, which account, which chain
 * the WALLET reports, a button to switch it to the vault's chain, and how much USDC the account
 * holds for gas there (read from the chain, not from the wallet).
 *
 * Optional by design. With no wallet the strip says so plainly and every read below still
 * works: a vault's state is public, and checking it needs no wallet and no account.
 */
import { useEffect, useState } from 'react'
import { Loader2, QrCode, RefreshCw, Wallet } from 'lucide-react'
import type { Chain } from '../../../lib/chains'
import { CONNECT_RIGHT_ACCOUNT, USE_ANOTHER_ACCOUNT, phoneWalletHint } from '../../../lib/arc/deploy-copy'
import { networkName, readNativeBalance, shortAddress } from '../../../lib/arc/vault-read'
import { formatUnitsExact } from '../../../lib/arc/vault-rules'
import { Button } from '../../ui/button'
import { Chip, CopyButton } from '../stellar/bits'
import { BLOCK, WALLET_ROW } from '../stellar/look'
import type { ArcWalletState } from './useArcWallet'

const GAS_REREAD_MS = 15_000
/** On 2026-11-02 Brave Shields blocked these reads for a real owner with a real MetaMask, and lowering Shields fixed it. */
const SHIELDS_HINT = 'If you use Brave, turn off Shields for this site (the lion icon in the address bar), then reload.'

export default function WalletBar({
  wallet,
  target,
  lead = false,
}: {
  wallet: ArcWalletState
  target: Chain
  /** The screen cannot go on without a wallet, so connecting one is the thing to press. */
  lead?: boolean
}) {
  const [picking, setPicking] = useState(false)
  const [gas, setGas] = useState<{ key: string; wei: bigint | null } | null>(null)
  const { options, looked, account, chainId, busy, error } = wallet
  const onTarget = chainId === target.chainId
  const gasKey = account ? `${target.id}:${account}` : ''

  // The account's USDC on the target chain, read from the registry RPCs. On Arc the gas
  // token IS USDC, so this is also what every fee below is paid from, and it moves with every
  // transaction this page sends: read once, it stayed at the balance from before the deploy.
  useEffect(() => {
    if (!account) return
    let alive = true
    const key = `${target.id}:${account}`
    const read = () => {
      if (document.visibilityState === 'hidden') return
      void readNativeBalance(target, account).then((wei) => {
        // A failed read keeps the last good number rather than blanking it.
        if (alive) setGas((g) => (wei === null && g?.key === key ? g : { key, wei }))
      })
    }
    read()
    const t = setInterval(read, GAS_REREAD_MS)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [account, target])

  const shownGas = gas && gas.key === gasKey ? gas.wei : undefined
  const noWallet = looked && options.length === 0 && !wallet.walletConnect
  // No browser wallet here, though a phone wallet could still connect: most owners need the extension.
  const noExtension = looked && options.length === 0 && wallet.walletConnect

  return (
    <section aria-label="Your wallet" className={account || picking || error ? BLOCK : undefined}>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <div className="min-w-0 max-w-[68ch] flex-1 basis-[320px]">
          <h2 className={account ? 'text-[19px] font-semibold tracking-[-0.018em]' : 'sr-only'}>
            {account ? `${wallet.wallet?.name ?? 'Your wallet'} connected` : 'Your wallet'}
          </h2>
          {account ? (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-foreground/75">
              <span className="font-mono text-[14px]" title={account}>
                {shortAddress(account)}
              </span>
              <CopyButton text={account} label="Copy address" />
              {chainId === null ? (
                <Chip tone="muted">Chain not reported</Chip>
              ) : onTarget ? (
                <Chip tone={target.testnet ? 'muted' : 'ok'}>Wallet reports {networkName(target)}</Chip>
              ) : (
                <Chip tone="warn">Wallet is on chain {chainId}, not {networkName(target)}</Chip>
              )}
              <button
                type="button"
                onClick={() => void wallet.refresh()}
                aria-label="Read the wallet's account and chain again"
                title="Read the wallet's account and chain again"
                className="-my-2 grid h-11 w-11 place-items-center rounded-full text-foreground/75 transition-colors duration-150 hover:bg-foreground/[0.07] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                <RefreshCw size={16} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <p className="text-[15px] leading-relaxed text-foreground/75">
              {!looked
                ? 'Looking for wallets in this browser...'
                : noWallet
                  ? 'No wallet found in this browser. You can read any vault without one. To deploy or run a vault you need a wallet such as Rabby or MetaMask: install one, then reload this page.'
                  : noExtension
                    ? 'No browser wallet found here. You can read any vault without one. To deploy or run a vault, open this page in the browser that has Rabby or MetaMask, or install one and reload. A phone wallet can connect too.'
                    : `Optional. Connect to deploy a vault you own, or to run one you already own. Reading needs no wallet. ${CONNECT_RIGHT_ACCOUNT}`}
            </p>
          )}
          {account && (
            <div className="mt-1.5 text-[15px] leading-relaxed text-foreground/75">
              Your USDC on {networkName(target)}:{' '}
              {shownGas === undefined ? (
                'reading...'
              ) : shownGas === null ? (
                'could not be read'
              ) : (
                <span className="font-semibold tabular-nums text-foreground">
                  {formatUnitsExact(shownGas, target.nativeCurrency.decimals)} USDC
                </span>
              )}
              <span className="block">On Arc, this same balance pays every network fee.</span>
              {shownGas === null && <div className="mt-1">{SHIELDS_HINT}</div>}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {account && chainId !== null && !onTarget && (
            <Button onClick={() => void wallet.switchTo(target)} disabled={busy}>
              {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              Switch to {networkName(target)}
            </Button>
          )}
          {account && (
            <Button variant="secondary" onClick={() => void wallet.chooseAccount()} disabled={busy}>
              {USE_ANOTHER_ACCOUNT}
            </Button>
          )}
          {account ? (
            <Button variant="ghost" onClick={wallet.disconnect} disabled={busy} title="This page stops using the wallet. Your wallet itself does not change.">
              Forget this wallet
            </Button>
          ) : (
            !noWallet && (
              <Button variant={lead ? 'default' : 'inverse'} onClick={() => setPicking((v) => !v)} disabled={busy || !looked} aria-expanded={picking}>
                {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Wallet size={17} aria-hidden="true" />}
                {busy ? 'Waiting for the wallet...' : 'Connect wallet'}
              </Button>
            )
          )}
        </div>
      </div>

      {picking && !account && (
        <ul className="mt-5 grid gap-2 sm:grid-cols-2" aria-label="Wallets you can connect">
          {options.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPicking(false)
                  void wallet.connect(o, target)
                }}
                className={WALLET_ROW}
              >
                {o.icon ? <img src={o.icon} alt="" className="h-6 w-6 rounded object-contain" /> : <Wallet size={18} aria-hidden="true" />}
                {o.name}
              </button>
            </li>
          ))}
          {wallet.walletConnect && (
            <li>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPicking(false)
                  void wallet.connect('walletconnect', target)
                }}
                className={WALLET_ROW}
              >
                <QrCode size={18} aria-hidden="true" />
                Phone wallet (WalletConnect)
              </button>
            </li>
          )}
          {wallet.walletConnect && <li className="mt-1 text-[15px] leading-relaxed text-foreground/75 sm:col-span-2">{phoneWalletHint(networkName(target))}</li>}
        </ul>
      )}

      {error && (
        <p role="alert" className="mt-4 text-[15px] font-medium text-danger">
          {error}
        </p>
      )}
    </section>
  )
}
