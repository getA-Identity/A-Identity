import type { ReactNode } from 'react'
import { Check, Minus } from 'lucide-react'
import { short } from '../../../lib/format'
import { CHAIN_BY_ID, type Chain } from '../../../lib/chains'
import { CopyButton } from '../../site/CopyButton'
import { DisplayHeading } from '../../ui/display'
import { Panel } from '../../ui/panel'
import TextLink from '../TextLink'
import { cn } from '../../../lib/utils'
import { plainActivity } from './activity'
import type { MarketAgent } from './types'

/** `unread` marks a line whose list did not load: that is neither met nor missing. */
export type QualitySignal = { ok: boolean; label: string; detail: string; miss: string; unread?: boolean }

/** What is and is not in place yet. Each line follows from a field of the live record. */
export function Signals({ signals }: { signals: QualitySignal[] }) {
  const unread = signals.filter((q) => q.unread).length
  return (
    <Panel className="rise">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <DisplayHeading size="title" as="h2">
          What is in place
        </DisplayHeading>
        <span className="text-small tabular-nums text-foreground/75">
          {signals.filter((q) => q.ok).length} of {signals.length} met
          {unread > 0 && `, ${unread} not read`}
        </span>
      </div>
      <p className="mt-2 text-small leading-snug text-foreground/75">Each line comes from the agent's live record, not from an opinion.</p>
      <ul className="mt-5 flex flex-col gap-4">
        {signals.map((q) => (
          <li key={q.label} className="flex items-start gap-3.5">
            <span aria-hidden="true" className={cn('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full', q.ok ? 'bg-foreground text-background' : 'bg-foreground/[0.09] text-foreground/75')}>
              {q.ok ? <Check size={14} strokeWidth={3} /> : <Minus size={14} strokeWidth={3} />}
            </span>
            <span className="min-w-0">
              <span className={cn('block text-body font-medium leading-snug', !q.ok && 'text-foreground/80')}>
                {q.label}
                <span className="sr-only">: {q.ok ? 'yes' : q.unread ? 'not read' : 'not yet'}</span>
              </span>
              <span className="mt-0.5 block text-small leading-snug text-foreground/75">{q.ok ? q.detail : q.miss}</span>
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

/** The recorded facts, each with the place to check it. */
export function Facts({ agent, chainInfo }: { agent: MarketAgent; chainInfo: Chain | undefined }) {
  const explorer = chainInfo?.explorer ?? CHAIN_BY_ID.arc.explorer
  const mono = (text: string, full?: string) => (
    <span className="break-all font-mono text-small" title={full}>
      {text}
    </span>
  )
  const positive = agent.positivePct ?? agent.feedbackBreakdown?.positivePct
  const b = agent.feedbackBreakdown
  const rated = b ? b.positive + b.neutral + b.negative : 0
  // Counted over every rating, also from people who never hired it, so the line says so. When none of
  // them did, a share of 100% would rest on nobody who knows its work: then it only says who spoke.
  const ratings =
    (agent.feedback?.count ?? 0) > 0
      ? positive != null && `${positive}% positive, from people who hired it or not`
      : rated > 0 && (rated === 1 ? '1 rating, from someone who has not hired it. It does not count.' : `${rated} ratings, from people who have not hired it. They do not count.`)
  const rows: [string, ReactNode][] = [
    ['Agent ID', mono(agent.id)],
    ['Public ID', agent.onchainAgentId ? agent.onchainExplorer ? <TextLink href={agent.onchainExplorer}>{agent.onchainAgentId}</TextLink> : agent.onchainAgentId : 'Not written yet'],
    ['Its receipt', agent.onchainTx ? agent.onchainExplorer ? <TextLink href={agent.onchainExplorer} className="font-mono" title={agent.onchainTx}>{short(agent.onchainTx)}</TextLink> : mono(short(agent.onchainTx), agent.onchainTx) : 'None yet'],
    ['Network', chainInfo ? `${chainInfo.shortName}, ${chainInfo.testnet ? 'test money' : 'real money'}` : 'Arc, test money'],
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
        'None yet, so this agent cannot be paid.'
      ),
    ],
    ...(ratings ? ([['All ratings', ratings]] as [string, ReactNode][]) : []),
    ['Category', agent.category],
    ['It can do', agent.capabilities.length > 0 ? agent.capabilities.join(', ') : 'Nothing listed yet'],
  ]
  return (
    <Panel className="rise">
      <DisplayHeading size="title" as="h2">
        On record
      </DisplayHeading>
      <dl className="mt-4">
        {rows.map(([k, v], i) => (
          <div key={k} className={cn('grid grid-cols-[7rem_minmax(0,1fr)] sm:grid-cols-[8.5rem_minmax(0,1fr)] items-baseline gap-x-4 py-3', i > 0 && 'border-t border-border')}>
            <dt className="text-small text-foreground/75">{k}</dt>
            <dd className="min-w-0 text-body font-medium">{v}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  )
}

/** The last few things it did, newest first, whichever way round the list came. */
export function RecentActivity({ activity }: { activity: MarketAgent['activity'] }) {
  return (
    <Panel className="rise">
      <DisplayHeading size="title" as="h2">
        Recent activity
      </DisplayHeading>
      {activity.length > 0 ? (
        <ul className="mt-4 border-t border-border">
          {[...activity]
            .sort((a, b) => b.at.localeCompare(a.at))
            .slice(0, 5)
            .map((ev, i) => (
              <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-6 border-b border-border py-3.5 last:border-b-0 last:pb-0">
                <span className="min-w-0 text-body [overflow-wrap:anywhere]">{plainActivity(ev.text)}</span>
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
