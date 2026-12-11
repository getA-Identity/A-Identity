import { BadgeCheck, CheckCircle2, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '../../ui/button'
import { OwlMascot } from '../../brand/OwlMascot'

/** A hosted wallet created with the agent, and what became of its starter funding. */
export type HostedWallet = {
  address: string
  explorer?: string
  funded: { amountUsd: number; txHash: string; explorerUrl: string; unconfirmed?: true } | { error: string; detail?: string } | null
  /** The wallet was found after the answer that created it was lost, so what became of its
   *  starter funding is not known here. Nothing is claimed about it either way. */
  fundingUnknown?: true
}

/**
 * The registered outcome card RegisterForm early-returns into: confirms the
 * new agent, shows the hosted wallet it was given (or the browser-key wallet),
 * then offers the real follow-ups (anchor on Arc, and for a browser key, prove
 * wallet control for KYA). Pure props component: every hook and async handler
 * stays in RegisterForm so the wizard's hook order never changes.
 */
export default function RegisterSuccess({
  name,
  wallet,
  hosted,
  hostedNote,
  ownFunding,
  kya,
  kyaBusy,
  kyaNote,
  anchored,
  anchorBusy,
  anchorNote,
  anchorOnchain,
  proveKya,
  onClose,
}: {
  name: string
  wallet: { address: string } | null
  hosted: HostedWallet | null
  /** Why the hosted wallet was not created, when it was asked for and did not arrive. */
  hostedNote: string | null
  /** What became of the starter funding for a wallet whose key the owner holds. Null when
   *  nothing is known, and then nothing is said. */
  ownFunding: HostedWallet['funded']
  kya: { verified: boolean; onchainTx?: string; onchainExplorer?: string } | null
  kyaBusy: boolean
  kyaNote: string | null
  anchored: { onchainTx?: string; onchainExplorer?: string; onchainAgentId?: string } | null
  anchorBusy: boolean
  anchorNote: string | null
  anchorOnchain: () => void
  proveKya: () => void
  onClose: () => void
}) {
  return (
    <div className="relative mt-5 overflow-hidden rounded-2xl border border-emerald-200 dark:border-emerald-500/25 bg-emerald-50/50 p-6">
      {/* The owl marks the good outcome. Decorative, so it stays out of the a11y tree and
          never overlaps the text: it sits in the card's empty top-right corner. */}
      <OwlMascot
        variant="geometric"
        width={264}
        className="pointer-events-none absolute -right-14 -top-16 hidden w-[264px] select-none opacity-90 sm:block"
      />
      <div className="flex items-center gap-2 font-bold text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 size={18} /> {name} is registered.
      </div>
      <ul className="mt-3 flex flex-col gap-1.5 text-sm text-foreground/70">
        <li>Permissions set (daily cap, auto-approve).</li>
        {hosted &&
          (hosted.funded && 'txHash' in hosted.funded ? (
            hosted.funded.unconfirmed ? (
              <li>It has a hosted wallet. Its test USDC was sent and is waiting for the chain to confirm.</li>
            ) : (
              <li>It has a hosted wallet with test USDC, so it can pay within your limits.</li>
            )
          ) : hosted.fundingUnknown ? (
            <li>It has a hosted wallet. Open Wallet to see whether its test USDC arrived.</li>
          ) : (
            <li>It has a hosted wallet. It needs test USDC before it can pay.</li>
          ))}
        {hostedNote && <li>It has no wallet yet. {hostedNote}</li>}
        {wallet && (kya?.verified ? <li>KYA verified: wallet control proven.</li> : <li>KYA pending: prove the agent controls its wallet below.</li>)}
        {wallet && <li>Wallet {wallet.address.slice(0, 10)}... is assigned to it.</li>}
        {wallet && ownFunding && 'txHash' in ownFunding && (
          <li>
            {ownFunding.unconfirmed
              ? `${ownFunding.amountUsd} test USDC was sent to it and is waiting for the chain to confirm.`
              : `${ownFunding.amountUsd} test USDC arrived in it.`}{' '}
            <a href={ownFunding.explorerUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-usdc hover:underline">
              View the transfer
            </a>
          </li>
        )}
        {wallet && ownFunding && 'error' in ownFunding && <li title={ownFunding.detail}>{ownFunding.error}</li>}
        {!anchored && <li>On-chain anchor is queued. Anchor it on Arc to mint a real ERC-8004 identity.</li>}
      </ul>

      {/* The hosted wallet: its address, and whether the starter funding arrived */}
      {hosted && (
        <div className="mt-4 rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <ShieldCheck size={16} className="text-accent" /> Hosted wallet on Arc testnet
          </div>
          <div className="mt-1 break-all font-mono text-xs text-foreground/80">{hosted.address}</div>
          {hosted.funded && 'txHash' in hosted.funded ? (
            <p className="mt-2 text-xs text-ok">
              {hosted.funded.unconfirmed
                ? `${hosted.funded.amountUsd} test USDC was sent and is waiting for the chain to confirm.`
                : `${hosted.funded.amountUsd} test USDC arrived.`}{' '}
              <a href={hosted.funded.explorerUrl} target="_blank" rel="noopener noreferrer" className="font-semibold hover:underline">
                View the transfer
              </a>
            </p>
          ) : hosted.funded && 'error' in hosted.funded ? (
            <p className="mt-2 text-xs text-warn" title={hosted.funded.detail}>
              {hosted.funded.error}{' '}
              <a href="https://faucet.circle.com" target="_blank" rel="noopener noreferrer" className="font-semibold hover:underline">
                Open the faucet
              </a>
            </p>
          ) : hosted.fundingUnknown ? (
            <p className="mt-2 text-xs text-foreground/60">
              The answer about its starter funding did not come back. Open Wallet to see its balance.
            </p>
          ) : null}
          <p className="mt-2 text-[11px] text-foreground/50">
            Circle holds this wallet's key and A-Identity moves funds only within the limits you set. It has no key of
            its own to prove, so this agent cannot be KYA verified or listed for hire. That needs an agent registered
            with your own key.
          </p>
        </div>
      )}

      {/* On-chain anchor: real ERC-8004 registration on Arc, human-triggered */}
      {anchored ? (
        <div className="mt-4 rounded-xl border border-usdc/25 bg-usdc/[0.05] p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-usdc">
            <BadgeCheck size={16} /> Anchored on Arc: ERC-8004 id #{anchored.onchainAgentId ?? '?'}
          </div>
          {anchored.onchainExplorer && (
            <a
              href={anchored.onchainExplorer}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-block break-all text-xs font-semibold text-usdc hover:underline"
            >
              View transaction on the Arc explorer
            </a>
          )}
        </div>
      ) : (
        <div className="mt-4">
          <button
            type="button"
            onClick={anchorOnchain}
            disabled={anchorBusy}
            className="rounded-full border border-usdc/30 px-4 py-2 text-sm font-semibold text-usdc transition-colors hover:bg-usdc/5 disabled:opacity-50"
          >
            {anchorBusy ? 'Anchoring on Arc...' : 'Anchor on Arc (register on-chain)'}
          </button>
          {anchorNote && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{anchorNote}</p>}
        </div>
      )}

      {/* KYA: prove the agent controls its wallet (real signature, not a stamp) */}
      {wallet && (
        <div className="mt-4">
          {kya?.verified ? (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/25 bg-emerald-50/60 dark:bg-emerald-500/10 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                <BadgeCheck size={16} /> KYA verified: wallet control proven
              </div>
              {kya.onchainExplorer ? (
                <a
                  href={kya.onchainExplorer}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-block break-all text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:underline"
                >
                  Attested on-chain: ERC-8004 ValidationRegistry (view tx)
                </a>
              ) : (
                <p className="mt-1 text-xs text-foreground/45">Anchor on Arc to also record this on the ERC-8004 ValidationRegistry.</p>
              )}
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={proveKya}
                disabled={kyaBusy}
                className="rounded-full border border-emerald-300 px-4 py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300 transition-colors hover:bg-emerald-50 disabled:opacity-50"
              >
                {kyaBusy ? 'Proving wallet control...' : 'Prove wallet control (KYA)'}
              </button>
              <p className="mt-2 text-xs text-foreground/45">
                Signs a challenge with your agent's wallet key (in your browser)
                {anchored ? ' and records it on the ERC-8004 ValidationRegistry.' : '. Anchor first for an on-chain attestation.'}
              </p>
              {kyaNote && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{kyaNote}</p>}
            </>
          )}
        </div>
      )}

      <div className="mt-4 flex gap-3">
        <Button asChild size="sm" className="text-sm">
          {hosted ? <Link to="/app/wallet">Open its wallet</Link> : <Link to="/app/marketplace">See it in Agent House</Link>}
        </Button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full border border-foreground/15 px-4 py-2 text-sm font-semibold text-foreground/70"
        >
          Close
        </button>
      </div>
    </div>
  )
}
