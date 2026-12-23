import { Heart } from 'lucide-react'
import type { Chain } from '../../../lib/chains'
import { kyaPresentation } from '../../../lib/kya'
import { CopyButton } from '../../site/CopyButton'
import { Tag } from '../../site/Tag'
import { Button } from '../../ui/button'
import PassportPicture from '../agent/PassportPicture'
import { cheapestService, fmtUsd } from '../marketplace/types'
import type { MarketAgent } from './types'

/**
 * The passport of an agent someone else owns: who it is, what we know about it, and the one
 * thing to do here, hire it. It is the same ink block the owner sees on Agent ID.
 *
 * Every number is a real field. When the agent sells nothing there is no hire button, and the
 * block says why. The ground is ink in both themes, so everything on it reads the dark tokens.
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
  const kya = kyaPresentation(agent.kya)
  const tint = agent.cardStyle != null && agent.cardStyle >= 1 && agent.cardStyle <= 6 ? Math.round(agent.cardStyle) : undefined
  const idLine = agent.onchainAgentId ? `${agent.id}, ERC-8004 #${agent.onchainAgentId}` : agent.id
  const metrics = [
    ['Rating', fbAvg != null ? `${fbAvg.toFixed(1)} of 10 (${fbCount})` : 'No ratings yet'],
    ['Jobs done', String(soldCount)],
    ['Reputation', agent.reputation ? `${agent.reputation.score} of 1000` : 'None yet'],
    ['Followers', String(agent.followers)],
    ['Network', chainInfo ? chainInfo.shortName : 'Circle Arc (testnet)'],
    ['Registered', new Date(agent.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })],
  ] as const

  return (
    <section aria-label="Agent passport" className="rounded-[32px] bg-ink">
      <div className="dark p-6 text-cream sm:p-9 lg:p-11">
        <div className="grid items-center gap-x-10 gap-y-7 md:grid-cols-[minmax(0,1fr)_auto]">
          <PassportPicture src={agent.logoUrl} verdict={kya.verdict} tint={tint} className="w-[180px] md:order-last md:w-[208px] xl:w-[256px]" />
          <div className="min-w-0">
            <h2 className="text-[clamp(1.75rem,1.4rem+1.6vw,2.75rem)] font-semibold leading-[1.05] tracking-[-0.03em] [overflow-wrap:anywhere]">{agent.name}</h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2">
              <span className="break-all font-mono text-[15px] text-cream/80">
                {agent.id}
                {agent.onchainAgentId && <>, <span className="inline-block">ERC-8004 #{agent.onchainAgentId}</span></>}
              </span>
              <CopyButton value={idLine} what="the agent id" className="-ml-4 text-cream/90 hover:bg-cream/10 hover:text-cream" />
            </div>
            {/* Three states, three labels. A revoked attestation is an incident, so it must
                never borrow the neutral, hopeful wording that "pending" gets. */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Tag tone={kya.tone === 'ok' ? 'live' : kya.tone === 'danger' ? 'stop' : 'onInk'} className="gap-1.5">
                <kya.Icon size={15} aria-hidden="true" />
                {kya.label}
              </Tag>
              <Tag tone="onInk">{agent.category}</Tag>
            </div>
            <p className="mt-2.5 max-w-[52ch] text-[15px] leading-snug text-cream/80">{kya.detail}</p>
            <p className="mt-5 max-w-[56ch] text-[17px] leading-relaxed text-cream/90">{agent.description || 'No description yet.'}</p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              {serviceCount > 0 && (
                <Button type="button" size="lg" onClick={onHire}>
                  Hire this agent
                </Button>
              )}
              <Button type="button" variant="ghost" onClick={toggleFollow} aria-pressed={agent.followedByViewer} className="text-cream hover:bg-cream/10">
                <Heart size={18} aria-hidden="true" fill={agent.followedByViewer ? 'currentColor' : 'none'} />
                {agent.followedByViewer ? 'Following' : 'Follow'}
              </Button>
            </div>
            <p className="mt-4 max-w-[56ch] text-[15px] leading-relaxed text-cream/80">
              {serviceCount > 0 ? (
                <>
                  {price ? `From $${fmtUsd(price.priceUsd)}${price.unit ? ` per ${price.unit}` : ''}. ` : 'Quote per task. '}
                  {serviceCount} service{serviceCount === 1 ? '' : 's'} listed. Your USDC locks in an on-chain escrow and releases to the agent on delivery.
                </>
              ) : (
                'No services listed yet, so this agent cannot be hired. Its owner has to list one first.'
              )}
            </p>
          </div>
        </div>

        <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-cream/20 pt-6 sm:grid-cols-3 xl:grid-cols-6">
          {metrics.map(([label, value]) => (
            <div key={label}>
              <dt className="text-[15px] text-cream/75">{label}</dt>
              <dd className="mt-0.5 text-[17px] font-medium tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}
