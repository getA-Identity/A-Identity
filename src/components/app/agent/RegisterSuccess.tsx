import type { ReactNode } from 'react'
import { BadgeCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { CopyButton } from '../../site/CopyButton'
import { Owl, OwlOnDisc } from '../../site/Owl'
import { Button } from '../../ui/button'
import TextLink from '../TextLink'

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
 * What RegisterForm shows once the agent exists: what really happened, the hosted wallet it was
 * given (or the wallet whose key the owner holds), then the two things left to do, anchoring it on
 * Arc and, for a browser key, proving control of the wallet. The state and the handlers live in
 * RegisterForm.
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
  const facts: { id: string; text: ReactNode; title?: string }[] = [{ id: 'limits', text: 'Permissions set (daily cap, auto-approve).' }]
  if (hosted)
    facts.push({
      id: 'hosted',
      text:
        hosted.funded && 'txHash' in hosted.funded
          ? hosted.funded.unconfirmed
            ? 'It has a hosted wallet. Its test USDC was sent and is waiting for the chain to confirm.'
            : 'It has a hosted wallet with test USDC, so it can pay within your limits.'
          : hosted.fundingUnknown
            ? 'It has a hosted wallet. Open Wallet to see whether its test USDC arrived.'
            : 'It has a hosted wallet. It needs test USDC before it can pay.',
    })
  if (hostedNote) facts.push({ id: 'no-wallet', text: `It has no wallet yet. ${hostedNote}` })
  if (wallet) {
    facts.push({ id: 'kya', text: kya?.verified ? 'KYA verified: wallet control proven.' : 'KYA pending: prove the agent controls its wallet below.' })
    facts.push({ id: 'wallet', text: `Wallet ${wallet.address.slice(0, 10)}... is assigned to it.` })
    if (ownFunding && 'txHash' in ownFunding)
      facts.push({
        id: 'funding',
        text: (
          <>
            {ownFunding.unconfirmed
              ? `${ownFunding.amountUsd} test USDC was sent to it and is waiting for the chain to confirm.`
              : `${ownFunding.amountUsd} test USDC arrived in it.`}{' '}
            <TextLink href={ownFunding.explorerUrl}>View the transfer</TextLink>
          </>
        ),
      })
    if (ownFunding && 'error' in ownFunding) facts.push({ id: 'funding', text: ownFunding.error, title: ownFunding.detail })
  }
  if (!anchored) facts.push({ id: 'anchor', text: 'On-chain anchor is queued. Anchor it on Arc to mint a real ERC-8004 identity.' })

  return (
    <div className="mt-8">
      <div className="grid items-center gap-x-8 gap-y-4 sm:grid-cols-[auto_minmax(0,1fr)]">
        <OwlOnDisc className="w-fit">
          <Owl pose="ok" width={170} decorative />
        </OwlOnDisc>
        <div className="min-w-0">
          <h3 role="status" className="text-[clamp(1.5rem,1.3rem+1vw,2.125rem)] font-semibold leading-[1.1] tracking-[-0.026em] [overflow-wrap:anywhere]">
            {name} is registered.
          </h3>
          <ul className="mt-3 flex flex-col gap-1.5 text-base leading-relaxed text-foreground/80">
            {facts.map((f) => (
              <li key={f.id} title={f.title}>
                {f.text}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* The hosted wallet: its address, and whether the starter funding arrived. */}
      {hosted && (
        <div className="mt-7 rounded-[20px] bg-foreground/[0.05] p-5">
          <p className="text-[17px] font-semibold">Hosted wallet on Arc testnet</p>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3">
            <span className="break-all font-mono text-[15px]">{hosted.address}</span>
            <CopyButton value={hosted.address} what="the wallet address" className="-ml-4 sm:ml-0" />
          </div>
          {hosted.funded && 'txHash' in hosted.funded ? (
            <p className="mt-2 text-base text-ok">
              {hosted.funded.unconfirmed ? `${hosted.funded.amountUsd} test USDC was sent and is waiting for the chain to confirm.` : `${hosted.funded.amountUsd} test USDC arrived.`}{' '}
              <TextLink href={hosted.funded.explorerUrl}>View the transfer</TextLink>
            </p>
          ) : hosted.funded && 'error' in hosted.funded ? (
            <p className="mt-2 text-base text-warn" title={hosted.funded.detail}>
              {hosted.funded.error} <TextLink href="https://faucet.circle.com">Open the faucet</TextLink>
            </p>
          ) : hosted.fundingUnknown ? (
            <p className="mt-2 text-base text-foreground/80">The answer about its starter funding did not come back. Open Wallet to see its balance.</p>
          ) : null}
          <p className="mt-3 max-w-[70ch] text-[15px] leading-relaxed text-foreground/75">
            Circle holds this wallet's key and A-Identity moves funds only within the limits you set. It has no key of its own to prove, so this agent cannot be KYA verified or listed for hire. That needs an agent registered with your own key.
          </p>
        </div>
      )}

      {/* What is left to do: the real ERC-8004 registration, pressed by a person, and for a
          browser key the proof that the agent controls its wallet. */}
      <div className="mt-7 border-t border-foreground/15" aria-live="polite">
        <div className="border-b border-foreground/15 py-5">
          {anchored ? (
            <>
              <p className="flex items-center gap-2.5 text-[17px] font-medium">
                <BadgeCheck size={20} aria-hidden="true" className="shrink-0 text-ok" /> Anchored on Arc: ERC-8004 id #{anchored.onchainAgentId ?? '?'}
              </p>
              {anchored.onchainExplorer && <TextLink href={anchored.onchainExplorer}>View transaction on the Arc explorer</TextLink>}
            </>
          ) : (
            <>
              <Button type="button" variant="secondary" onClick={anchorOnchain} disabled={anchorBusy}>
                {anchorBusy ? 'Anchoring on Arc...' : 'Anchor on Arc (register on-chain)'}
              </Button>
              {anchorNote && <p className="mt-3 text-base text-warn">{anchorNote}</p>}
            </>
          )}
        </div>
        {wallet && (
          <div className="border-b border-foreground/15 py-5">
            {kya?.verified ? (
              <>
                <p className="flex items-center gap-2.5 text-[17px] font-medium">
                  <BadgeCheck size={20} aria-hidden="true" className="shrink-0 text-ok" /> KYA verified: wallet control proven
                </p>
                {kya.onchainExplorer ? (
                  <TextLink href={kya.onchainExplorer}>Attested on-chain: ERC-8004 ValidationRegistry (view tx)</TextLink>
                ) : (
                  <p className="mt-1 text-[15px] text-foreground/75">Anchor on Arc to also record this on the ERC-8004 ValidationRegistry.</p>
                )}
              </>
            ) : (
              <>
                <Button type="button" variant="secondary" onClick={proveKya} disabled={kyaBusy}>
                  {kyaBusy ? 'Proving wallet control...' : 'Prove wallet control (KYA)'}
                </Button>
                <p className="mt-3 text-[15px] leading-relaxed text-foreground/75">
                  Signs a challenge with your agent's wallet key (in your browser)
                  {anchored ? ' and records it on the ERC-8004 ValidationRegistry.' : '. Anchor first for an on-chain attestation.'}
                </p>
                {kyaNote && <p className="mt-2 text-base text-warn">{kyaNote}</p>}
              </>
            )}
          </div>
        )}
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        <Button asChild>{hosted ? <Link to="/app/wallet">Open its wallet</Link> : <Link to="/app/marketplace">See it in Agent House</Link>}</Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  )
}
