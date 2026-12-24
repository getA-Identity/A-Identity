import { Heart } from 'lucide-react'
import type { Chain } from '../../../lib/chains'
import { CopyButton } from '../../site/CopyButton'
import { Tag } from '../../site/Tag'
import { Button } from '../../ui/button'
import Passport from '../agent/Passport'
import PassportPicture from '../agent/PassportPicture'
import { cheapestService, fmtUsd } from '../marketplace/types'
import { useKya } from '../../../store/holders'
import { proofDay } from './activity'
import type { MarketAgent } from './types'

/**
 * The passport of an agent someone else owns: who it is, what we know about it, and the one
 * thing to do here, hire it. It is the same ink block the owner sees on Agent ID.
 *
 * Every number is a real field. When the agent sells nothing, or must not be paid, there is no hire
 * button, and the block says why.
 */
export default function ProfileHero({
  agent,
  chainInfo,
  fbAvg,
  fbCount,
  soldCount,
  toggleFollow,
  onHire,
}: {
  agent: MarketAgent
  chainInfo: Chain | undefined
  fbAvg: number | null
  fbCount: number
  soldCount: number
  toggleFollow: () => void
  /** Brings the services on screen, which is where hiring really starts. */
  onHire: () => void
}) {
  const price = cheapestService(agent)
  const serviceCount = agent.services?.length ?? 0
  const kya = useKya(agent)
  const refused = kya.verdict === 'deny'
  const proved = kya.status === 'verified' ? proofDay(agent.activity) : null
  const tint = agent.cardStyle != null && agent.cardStyle >= 1 && agent.cardStyle <= 6 ? Math.round(agent.cardStyle) : undefined
  const idLine = agent.onchainAgentId ? `${agent.id}, public ID ${agent.onchainAgentId}` : agent.id
  const metrics = [
    ['Rating', fbAvg != null ? `${fbAvg.toFixed(1)} of 10 (${fbCount})` : 'Not rated yet'],
    ['Jobs done', String(soldCount)],
    ['Score', agent.reputation ? `${agent.reputation.score} of 1000` : 'None yet'],
    ['Followers', String(agent.followers)],
    ['Network', chainInfo ? `${chainInfo.shortName}, ${chainInfo.testnet ? 'test money' : 'real money'}` : 'Arc, test money'],
    ['Registered', new Date(agent.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })],
  ] as const

  return (
    <Passport
      name={agent.name}
      id={
        <span className="flex flex-wrap items-center gap-x-2">
          <span className="break-all">
            {agent.id}
            {agent.onchainAgentId && <>, <span className="inline-block">public ID {agent.onchainAgentId}</span></>}
          </span>
          <CopyButton value={idLine} what="the agent id" className="-ml-4 font-sans" />
        </span>
      }
      tags={
        // Three states, three labels. A revoked attestation is an incident, so it must never
        // borrow the neutral, hopeful wording that "pending" gets.
        <>
          <Tag tone={kya.tone === 'ok' ? 'live' : kya.tone === 'danger' ? 'stop' : 'onInk'} className="gap-1.5">
            <kya.Icon size={16} aria-hidden="true" />
            {kya.label}
          </Tag>
          <Tag tone="onInk">{agent.category}</Tag>
        </>
      }
      about={proved ? `${kya.detail} Checked on ${proved}.` : kya.detail}
      picture={<PassportPicture src={agent.logoUrl} verdict={kya.verdict} tint={tint} />}
      facts={metrics}
    >
      <p className="mt-5 max-w-[56ch] text-body text-foreground/90">{agent.description || 'No description yet.'}</p>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {serviceCount > 0 && !refused && (
          <Button type="button" size="lg" onClick={onHire}>
            Hire this agent
          </Button>
        )}
        <Button type="button" size="lg" variant="secondary" onClick={toggleFollow} aria-pressed={agent.followedByViewer}>
          <Heart size={18} aria-hidden="true" fill={agent.followedByViewer ? 'currentColor' : 'none'} />
          {agent.followedByViewer ? 'Following' : 'Follow'}
        </Button>
      </div>
      <p className="mt-4 max-w-[56ch] text-small text-foreground/80">
        {refused ? (
          'It cannot be hired here.'
        ) : serviceCount > 0 ? (
          <>
            {price ? `From $${fmtUsd(price.priceUsd)}${price.unit ? ` per ${price.unit}` : ''}. ` : 'Quote per task. '}
            {serviceCount} service{serviceCount === 1 ? '' : 's'} listed. The USDC is held when you hire and paid out when you approve the work.
          </>
        ) : (
          'No services listed yet, so this agent cannot be hired. Its owner has to list one first.'
        )}
      </p>
    </Passport>
  )
}
