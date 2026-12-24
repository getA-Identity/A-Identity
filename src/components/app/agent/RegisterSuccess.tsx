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
  const facts: { id: string; text: ReactNode; title?: string }[] = [{ id: 'limits', text: 'Its limits are set.' }]
  if (hosted)
    facts.push({
      id: 'hosted',
      text:
        hosted.funded && 'txHash' in hosted.funded
          ? hosted.funded.unconfirmed
            ? 'It has a hosted wallet. Its test USDC was sent and has not arrived yet.'
            : 'It has a hosted wallet with test USDC, so it can pay within your limits.'
          : hosted.fundingUnknown
            ? 'It has a hosted wallet. Open Wallet to see whether its test USDC arrived.'
            : 'It has a hosted wallet. It needs test USDC before it can pay.',
    })
  if (hostedNote) facts.push({ id: 'no-wallet', text: `It has no wallet yet. ${hostedNote}` })
  if (wallet) {
    facts.push({ id: 'kya', text: kya?.verified ? 'It proved that it controls its wallet.' : 'It has not proved its wallet yet. You can do that below.' })
    facts.push({ id: 'wallet', text: `Wallet ${wallet.address.slice(0, 10)}... is assigned to it.` })
    if (ownFunding && 'txHash' in ownFunding)
      facts.push({
        id: 'funding',
        text: (
          <>
            {ownFunding.unconfirmed
              ? `${ownFunding.amountUsd} test USDC was sent to it and has not arrived yet.`
              : `${ownFunding.amountUsd} test USDC arrived in it.`}{' '}
            <TextLink href={ownFunding.explorerUrl}>See the payment</TextLink>
          </>
        ),
      })
    if (ownFunding && 'error' in ownFunding) facts.push({ id: 'funding', text: ownFunding.error, title: ownFunding.detail })
  }
  if (!anchored) facts.push({ id: 'anchor', text: 'Its public ID is not written yet. Write it on Arc below, so that anyone can look it up.' })

  return (
    <div className="mt-8">
      <div className="grid items-center gap-x-8 gap-y-4 sm:grid-cols-[auto_minmax(0,1fr)]">
        <OwlOnDisc className="w-fit">
          <Owl pose="ok" width={170} decorative />
        </OwlOnDisc>
        <div className="min-w-0">
          <h3 role="status" className="text-title font-semibold [overflow-wrap:anywhere]">
            {name} is registered.
          </h3>
          <ul className="mt-3 flex flex-col gap-1.5 text-body text-foreground/80">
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
        <div className="mt-7 rounded-card bg-foreground/[0.05] p-5">
          <p className="text-body font-semibold">Hosted wallet on Arc, with test money</p>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3">
            <span className="break-all font-mono text-small">{hosted.address}</span>
            <CopyButton value={hosted.address} what="the wallet address" className="-ml-4 sm:ml-0" />
          </div>
          {hosted.funded && 'txHash' in hosted.funded ? (
            <p className="mt-2 text-body text-ok">
              {hosted.funded.unconfirmed ? `${hosted.funded.amountUsd} test USDC was sent and has not arrived yet.` : `${hosted.funded.amountUsd} test USDC arrived.`}{' '}
              <TextLink href={hosted.funded.explorerUrl}>See the payment</TextLink>
            </p>
          ) : hosted.funded && 'error' in hosted.funded ? (
            <p className="mt-2 text-body text-warn" title={hosted.funded.detail}>
              {hosted.funded.error} <TextLink href="https://faucet.circle.com">Get free test USDC</TextLink>
            </p>
          ) : hosted.fundingUnknown ? (
            <p className="mt-2 text-body text-foreground/80">The answer about its starter funding did not come back. Open Wallet to see its balance.</p>
          ) : null}
          <p className="mt-3 max-w-[70ch] text-small text-foreground/75">
            Circle holds this wallet's key and A-Identity moves funds only within the limits you set. The agent has no key of its own to sign with, so it cannot prove its wallet or be listed for hire. That needs an agent registered with your own key.
          </p>
        </div>
      )}

      {/* What is left to do: the real ERC-8004 registration, pressed by a person, and for a
          browser key the proof that the agent controls its wallet. */}
      <div className="mt-7 border-t border-border" aria-live="polite">
        <div className="border-b border-border py-5">
          {anchored ? (
            <>
              <p className="flex items-center gap-2.5 text-body font-medium">
                <BadgeCheck size={20} aria-hidden="true" className="shrink-0 text-ok" /> Its public ID on Arc is {anchored.onchainAgentId ?? 'written, but the number did not come back'}
              </p>
              {anchored.onchainExplorer && <TextLink href={anchored.onchainExplorer}>See the public record</TextLink>}
            </>
          ) : (
            <>
              <Button type="button" variant="secondary" onClick={anchorOnchain} disabled={anchorBusy}>
                {anchorBusy ? 'Writing its public ID...' : 'Write its public ID on Arc'}
              </Button>
              {anchorNote && <p className="mt-3 text-body text-warn">{anchorNote}</p>}
            </>
          )}
        </div>
        {wallet && (
          <div className="border-b border-border py-5">
            {kya?.verified ? (
              <>
                <p className="flex items-center gap-2.5 text-body font-medium">
                  <BadgeCheck size={20} aria-hidden="true" className="shrink-0 text-ok" /> It proved that it controls its wallet
                </p>
                {kya.onchainExplorer ? (
                  <TextLink href={kya.onchainExplorer}>See the public record of the proof</TextLink>
                ) : (
                  <p className="mt-1 text-small text-foreground/75">This proof is kept with us. It is also written in public when the agent already has a public ID.</p>
                )}
              </>
            ) : (
              <>
                <Button type="button" variant="secondary" onClick={proveKya} disabled={kyaBusy}>
                  {kyaBusy ? 'Proving...' : 'Prove that it controls its wallet'}
                </Button>
                <p className="mt-3 text-small text-foreground/75">
                  Your browser signs one message with your agent's key.
                  {anchored ? ' The proof is also written in public.' : ' Write its public ID first if you want the proof written in public too.'}
                </p>
                {kyaNote && <p className="mt-2 text-body text-warn">{kyaNote}</p>}
              </>
            )}
          </div>
        )}
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        <Button asChild>{hosted ? <Link to="/app/wallet">Open its wallet</Link> : <Link to="/app/marketplace">See it in the marketplace</Link>}</Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  )
}
