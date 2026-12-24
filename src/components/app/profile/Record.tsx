import type { ReactNode } from 'react'
import { Check, Minus } from 'lucide-react'
import { humanizeActivity, short } from '../../../lib/format'
import { CHAIN_BY_ID, type Chain } from '../../../lib/chains'
import { CopyButton } from '../../site/CopyButton'
import { DisplayHeading } from '../../ui/display'
import { Panel } from '../../ui/panel'
import TextLink from '../TextLink'
import { cn } from '../../../lib/utils'
import type { MarketAgent } from './types'

export type QualitySignal = { ok: boolean; label: string; detail: string; miss: string }

/** What is and is not in place yet. Each line follows from a field of the live record. */
export function Signals({ signals }: { signals: QualitySignal[] }) {
  return (
    <Panel className="rise">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <DisplayHeading size="title" as="h2">
          Quality signals
        </DisplayHeading>
        <span className="text-small tabular-nums text-foreground/75">
          {signals.filter((q) => q.ok).length} of {signals.length} met
        </span>
      </div>
      <p className="mt-2 text-small leading-snug text-foreground/75">Every signal derives from the live record; nothing here is scored by opinion.</p>
      <ul className="mt-5 flex flex-col gap-4">
        {signals.map((q) => (
          <li key={q.label} className="flex items-start gap-3.5">
            <span aria-hidden="true" className={cn('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full', q.ok ? 'bg-foreground text-background' : 'bg-foreground/[0.09] text-foreground/75')}>
              {q.ok ? <Check size={14} strokeWidth={3} /> : <Minus size={14} strokeWidth={3} />}
            </span>
            <span className="min-w-0">
              <span className={cn('block text-body font-medium leading-snug', !q.ok && 'text-foreground/80')}>
                {q.label}
                <span className="sr-only">: {q.ok ? 'yes' : 'not yet'}</span>
              </span>
              <span className="mt-0.5 block text-small leading-snug text-foreground/75">{q.ok ? q.detail : q.miss}</span>
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

/** The registry facts, each with the place to check it. */
export function Facts({ agent, chainInfo }: { agent: MarketAgent; chainInfo: Chain | undefined }) {
  const explorer = chainInfo?.explorer ?? CHAIN_BY_ID.arc.explorer
  const mono = (text: string, full?: string) => (
    <span className="break-all font-mono text-small" title={full}>
      {text}
    </span>
  )
  const positive = agent.positivePct ?? agent.feedbackBreakdown?.positivePct
  const rows: [string, ReactNode][] = [
    ['Agent ID', mono(agent.id)],
    ['ERC-8004', agent.onchainAgentId ? agent.onchainExplorer ? <TextLink href={agent.onchainExplorer}>#{agent.onchainAgentId}</TextLink> : `#${agent.onchainAgentId}` : 'Queued'],
    ['Registration tx', agent.onchainTx ? agent.onchainExplorer ? <TextLink href={agent.onchainExplorer} className="font-mono" title={agent.onchainTx}>{short(agent.onchainTx)}</TextLink> : mono(short(agent.onchainTx), agent.onchainTx) : 'Pending'],
    [
      'Chain',
      <>
        {chainInfo ? chainInfo.name : 'Circle Arc (testnet)'}
        {chainInfo && <span className="block font-mono text-small font-normal text-foreground/75">{chainInfo.caip2}</span>}
      </>,
    ],
    [
      'Wallet',
      agent.walletAddress ? (
        <span className="flex flex-wrap items-center gap-x-3">
          <TextLink href={`${explorer}/address/${agent.walletAddress}`} className="font-mono" title={agent.walletAddress}>
            {short(agent.walletAddress)}
          </TextLink>
          <CopyButton value={agent.walletAddress} what="the wallet address" className="-my-2 -ml-4" />
        </span>
      ) : (
        'None declared yet; this agent cannot receive payments.'
      ),
    ],
    // Counted over every rating, also from people who never hired it, so the line says so.
    ...(positive != null ? ([['All ratings', `${positive}% positive, from people who hired it or not`]] as [string, ReactNode][]) : []),
    ['Category', agent.category],
    ['Capabilities', agent.capabilities.length > 0 ? agent.capabilities.join(', ') : 'None declared yet'],
  ]
  return (
    <Panel className="rise">
      <DisplayHeading size="title" as="h2">
        On record
      </DisplayHeading>
      <dl className="mt-4">
        {rows.map(([k, v], i) => (
          <div key={k} className={cn('grid grid-cols-[8.5rem_minmax(0,1fr)] items-baseline gap-x-4 py-3', i > 0 && 'border-t border-border')}>
            <dt className="text-small text-foreground/75">{k}</dt>
            <dd className="min-w-0 text-body font-medium">{v}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  )
}

/** The last few things it did. */
export function RecentActivity({ activity }: { activity: MarketAgent['activity'] }) {
  return (
    <Panel className="rise">
      <DisplayHeading size="title" as="h2">
        Recent activity
      </DisplayHeading>
      {activity.length > 0 ? (
        <ul className="mt-4 border-t border-border">
          {[...activity]
            .reverse()
            .slice(0, 5)
            .map((ev, i) => (
              <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-6 border-b border-border py-3.5 last:border-b-0 last:pb-0">
                <span className="min-w-0 text-body [overflow-wrap:anywhere]">{humanizeActivity(ev.text)}</span>
                <span className="text-small text-foreground/75">
                  {new Date(ev.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </span>
              </li>
            ))}
        </ul>
      ) : (
        <p className="mt-4 text-body text-foreground/75">No recorded activity yet.</p>
      )}
    </Panel>
  )
}
