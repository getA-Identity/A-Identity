import { type ReactNode } from 'react'
import { Heart } from 'lucide-react'
import { CHAIN_BY_ID, type ChainId } from '../../../lib/chains'
import { short } from '../../../lib/format'
import { cn } from '../../../lib/utils'
import { useKya } from '../../../store/holders'
import { Tag } from '../../site/Tag'
import { ChainRow } from './AgentCardChrome'
import { Stars } from './Stars'
import { cheapestService, fmtUsd, PAY_LABELS, type MarketAgent } from './types'

/**
 * What the marketplace knows about one agent, as short lines with a name and a value. The row
 * of the list and the agent's own page have them all; the card keeps the few a choice is made on.
 * Every line maps to one field of the backend, and a line with nothing to say is not
 * drawn.
 */

/** What it costs: the lowest listed price, or the plain truth when none is listed. */
export function PriceLine({ a, className }: { a: MarketAgent; className?: string }) {
  const c = cheapestService(a)
  return (
    <span className={cn('text-sub font-semibold tabular-nums', className)}>
      {c ? (
        <>
          from ${fmtUsd(c.priceUsd)}
          {c.unit && <span className="text-body font-normal text-foreground/75"> per {c.unit}</span>}
        </>
      ) : (
        'Quote per task'
      )}
    </span>
  )
}

export function AgentFacts({ a, className }: { a: MarketAgent; className?: string }) {
  const pct = a.feedbackBreakdown?.positivePct ?? null
  const sold = a.soldCount ?? 0
  const payments = a.payments ?? ['escrow']
  const by = [payments.includes('escrow') && PAY_LABELS.escrow, payments.includes('x402') && PAY_LABELS.x402].filter(Boolean).join(', ')
  const chain = a.chain in CHAIN_BY_ID ? CHAIN_BY_ID[a.chain as ChainId] : undefined
  const lines: [string, ReactNode][] = [
    ['Rating', <Stars key="r" avg={a.feedback?.avg ?? null} count={a.feedback?.count ?? 0} size={13} />],
  ]
  // Counted over everyone who rated it. With no client among them it is not a number to show.
  if (pct != null && (a.feedback?.count ?? 0) > 0) lines.push(['All ratings', `${pct}% positive`])
  if (sold > 0) lines.push(['Sold', String(sold)])
  lines.push(['Score', `${a.reputation ? a.reputation.score : '-'} of 1000`])
  lines.push(['Network', <ChainRow key="c" chains={a.chains ?? [a.chain]} />])
  if (by) lines.push(['Paid', by])
  lines.push([
    'Wallet',
    a.walletAddress ? (
      <span key="w" className="font-mono text-small" title={`It is paid at this wallet${chain ? ` on ${chain.name}` : ''}: ${a.walletAddress}`}>
        {short(a.walletAddress)}
      </span>
    ) : (
      'None yet'
    ),
  ])
  return (
    <dl className={cn('text-small', className)}>
      {lines.map(([name, value]) => (
        <div key={name} className="flex min-h-8 items-center justify-between gap-3">
          <dt className="shrink-0 text-foreground/75">{name}</dt>
          <dd className="min-w-0 text-right tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Whether the agent proved it controls its wallet, or must not be paid, and whether it gave an address it can be called at. */
export function AgentState({ a }: { a: MarketAgent }) {
  const { verdict } = useKya(a)
  return (
    <>
      <Tag tone={verdict === 'deny' ? 'stop' : verdict === 'allow' ? 'live' : 'careful'}>
        {verdict === 'deny' ? "Don't pay" : verdict === 'allow' ? 'Wallet proved' : 'Wallet not proved yet'}
      </Tag>
      {a.online && <Tag>Can be called directly</Tag>}
    </>
  )
}

export function FollowButton({ a, onToggle, className }: { a: MarketAgent; onToggle: (id: string) => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={() => onToggle(a.id)}
      aria-pressed={a.followedByViewer}
      aria-label={`${a.followedByViewer ? 'Unfollow' : 'Follow'} ${a.name}, ${a.followers} follower${a.followers === 1 ? '' : 's'}`}
      className={cn(
        'inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full px-4 text-small font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
        a.followedByViewer ? 'bg-row text-accent hover:bg-secondary' : 'bg-foreground/[0.07] hover:bg-foreground/[0.12]',
        className,
      )}
    >
      <Heart size={16} aria-hidden="true" fill={a.followedByViewer ? 'currentColor' : 'none'} />
      {a.followedByViewer ? 'Following' : 'Follow'}
      <span className="tabular-nums opacity-80">{a.followers}</span>
    </button>
  )
}
