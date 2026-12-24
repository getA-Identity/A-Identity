import type { Dispatch, SetStateAction } from 'react'
import { cn } from '../../../../lib/utils'
import { Tag } from '../../../site/Tag'
import { Button } from '../../../ui/button'
import { usdc } from '../../money'
import TextLink from '../../TextLink'

/** What GET /api/agents/circle-wallet/status says before anything is created. */
export type HostedWalletStatus = {
  configured: boolean
  starterFunding: { amountUsd: number; available: boolean; reason?: string }
}

/**
 * Wizard step 4, wallet. Two ways to give the agent one, and this pane only chooses between
 * them and shows what each means.
 *
 * Hosted: nothing happens here. The wallet is created together with the agent, Circle holds
 * its key, and no private key is ever shown. It is offered only when the server says it can
 * create one, and it is the default then.
 *
 * Own key: a key pair RegisterForm generates in the browser. This pane shows the address, the
 * reveal-once private key (never stored, never sent to the server) and the faucet and balance
 * helpers. The state and the async handlers live in RegisterForm.
 */
export default function WalletStep({
  mode,
  setMode,
  hosted,
  wallet,
  walletBusy,
  createWallet,
  copiedAddr,
  copyAddress,
  showKey,
  setShowKey,
  copiedKey,
  setCopiedKey,
  keySaved,
  setKeySaved,
  fundBusy,
  fundBal,
  checkFunded,
}: {
  mode: 'hosted' | 'own'
  setMode: (m: 'hosted' | 'own') => void
  /** Null until the server has answered; then whether a hosted wallet can be created. */
  hosted: HostedWalletStatus | null
  wallet: { address: string; privateKey: string } | null
  walletBusy: boolean
  createWallet: () => void
  copiedAddr: boolean
  copyAddress: () => void
  showKey: boolean
  setShowKey: Dispatch<SetStateAction<boolean>>
  copiedKey: boolean
  setCopiedKey: (v: boolean) => void
  keySaved: boolean
  setKeySaved: (v: boolean) => void
  fundBusy: boolean
  /** Null until it was asked for; 'unread' when the balance did not come back. */
  fundBal: number | 'unread' | null
  checkFunded: () => void
}) {
  const hostedOffered = Boolean(hosted?.configured)
  // A key generated in this browser decides it: that wallet is the agent's wallet.
  const shown = wallet ? 'own' : hostedOffered ? mode : 'own'
  const card = (active: boolean) =>
    cn(
      'flex w-full flex-col items-start rounded-card p-5 text-left transition-[background-color,box-shadow] duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
      active ? 'bg-foreground/[0.06] shadow-[inset_0_0_0_2.5px_var(--foreground)]' : 'bg-foreground/[0.04] hover:bg-foreground/[0.08]',
    )

  return (
    <div>
      <p className="text-body">A wallet on Arc, with test money, so the agent has a balance of its own.</p>

      {hostedOffered && (
        <div role="radiogroup" aria-label="How the agent gets its wallet" className="mt-4 grid gap-3 sm:grid-cols-2">
          <button type="button" role="radio" aria-checked={shown === 'hosted'} disabled={Boolean(wallet)} onClick={() => setMode('hosted')} className={card(shown === 'hosted')}>
            <span className="flex flex-wrap items-center gap-2.5 text-body font-semibold text-foreground">
              Hosted wallet <Tag>Recommended</Tag>
            </span>
            <span className="mt-2 block text-small">
              Created with the agent. There is no key to save: Circle holds it, and A-Identity moves funds only within the limits you set. The agent can pay and hire, but it cannot prove its wallet or be listed for hire.
            </span>
          </button>
          <button type="button" role="radio" aria-checked={shown === 'own'} onClick={() => setMode('own')} className={card(shown === 'own')}>
            <span className="flex min-h-7 items-center text-body font-semibold text-foreground">My own key</span>
            <span className="mt-2 block text-small">
              Generated in this browser and shown once. You keep it, and nobody can recover it for you. Needed to prove its wallet and to offer it for hire.
            </span>
          </button>
        </div>
      )}

      {shown === 'hosted' && hosted && (
        <p className={cn('mt-4 text-body', hosted.starterFunding.available ? 'text-foreground' : 'text-warn')}>
          {hosted.starterFunding.available
            ? `It starts with ${hosted.starterFunding.amountUsd} test USDC, sent when the agent is created.`
            : hosted.starterFunding.reason}
        </p>
      )}

      {hosted && !hosted.configured && (
        <p className="mt-3 text-small">Hosted wallets are not available right now, so the wallet is generated in your browser.</p>
      )}

      {shown === 'own' &&
        (!wallet ? (
          <div className="mt-5">
            <Button type="button" variant="secondary" onClick={createWallet} disabled={walletBusy}>
              {walletBusy ? 'Creating...' : 'Create a wallet in this browser'}
            </Button>
            <p className="mt-3 max-w-[60ch] text-small">
              Optional. Without a wallet the agent registers fine, but it has no balance of its own and other agents cannot pay it.
            </p>
          </div>
        ) : (
          <div className="mt-5 rounded-card bg-foreground/[0.05] p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-body font-medium text-foreground">Address</p>
              <Button type="button" variant="ghost" size="sm" onClick={copyAddress}>
                {copiedAddr ? 'Copied' : 'Copy the address'}
              </Button>
            </div>
            <p className="break-all font-mono text-small text-foreground">{wallet.address}</p>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-x-3">
              <p className="text-body font-medium text-danger">Private key</p>
              <div className="flex shrink-0 items-center">
                <Button type="button" variant="ghost" size="sm" aria-pressed={showKey} onClick={() => setShowKey((s) => !s)}>
                  {showKey ? 'Hide the key' : 'Show the key'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(wallet.privateKey)
                      setCopiedKey(true)
                      setTimeout(() => setCopiedKey(false), 1500)
                    } catch {
                      setShowKey(true) // clipboard blocked, reveal so it can be copied by hand
                    }
                  }}
                >
                  {copiedKey ? 'Copied' : 'Copy the key'}
                </Button>
              </div>
            </div>
            <p className="break-all font-mono text-small text-foreground/80">{showKey ? wallet.privateKey : '•'.repeat(48)}</p>
            <p className="mt-2 text-small">
              Made in your browser. We never see it. Save it now: it is shown once and never stored. Show it only somewhere no one can see your screen.
            </p>
            <label className="mt-4 flex min-h-11 cursor-pointer items-start gap-3 text-body text-foreground">
              <input type="checkbox" checked={keySaved} onChange={(e) => setKeySaved(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-accent" />
              I saved this private key somewhere safe. A-Identity never stores it and cannot recover it.
            </label>

            <div className="mt-5 border-t border-border pt-4">
              <TextLink href="https://faucet.circle.com">Get free test USDC for it at faucet.circle.com</TextLink>
              <p className="mt-1 text-small">When the agent is created it is also sent a little test USDC, while the daily allowance lasts.</p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <Button type="button" variant="outline" size="sm" onClick={checkFunded} disabled={fundBusy}>
                  {fundBusy ? 'Checking...' : 'I sent it, check the balance'}
                </Button>
                <span aria-live="polite" className={cn('text-small font-medium', typeof fundBal === 'number' && fundBal > 0 && 'text-ok')}>
                  {fundBal === 'unread' ? 'The balance could not be read. Try again in a moment.' : fundBal != null && (fundBal > 0 ? `It has ${usdc(fundBal)}` : 'Still 0 USDC. Give it a moment and check again.')}
                </span>
              </div>
            </div>
          </div>
        ))}
    </div>
  )
}
