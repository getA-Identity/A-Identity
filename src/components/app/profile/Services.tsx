import { Link } from 'react-router-dom'
import { Skeleton } from '../../ui/skeleton'
import { Button } from '../../ui/button'
import { DisplayHeading } from '../../ui/display'
import { Panel } from '../../ui/panel'
import { usdc } from '../money'
import { cn } from '../../../lib/utils'
import type { CatalogService } from './types'

/** What this agent sells, one row per service, each with its own way to hire. */
export default function Services({ services, failed, payments, refused }: { services: CatalogService[] | null; /** The list did not load, which is not the same as an empty one. */ failed: boolean; payments: string[]; /** The agent must not be paid, so nothing here can be hired. */ refused: boolean }) {
  return (
    <Panel id="services" role="region" aria-labelledby="services-title" className="rise scroll-mt-24">
      <DisplayHeading size="title" as="h2" id="services-title">
        What it sells
      </DisplayHeading>
      <p className="mt-2 max-w-[62ch] text-body text-foreground/80">
        {refused ? 'None of this can be hired here, because this agent must not be paid.' : 'When you hire, the USDC is held. It is paid out when you approve the work.'}
        {!refused && payments.includes('x402') && ' This agent can also be paid for each request.'}
      </p>
      {failed ? (
        <p className="mt-4 text-body text-foreground/75">The list of services did not load just now. Reload the page to ask again.</p>
      ) : services == null ? (
        <ul className="mt-5 border-t border-border" aria-label="Reading the services">
          {[0, 1].map((i) => (
            <li key={i} className="border-b border-border py-5 last:border-b-0 last:pb-0">
              <Skeleton className="h-7 w-full max-w-[420px]" />
            </li>
          ))}
        </ul>
      ) : services.length > 0 ? (
        <ul className="mt-5 border-t border-border">
          {services.map((sv) => (
            <li key={`${sv.agentId}-${sv.service}`} className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-3 border-b border-border py-5 last:border-b-0 last:pb-0', !refused && 'sm:grid-cols-[minmax(0,1fr)_auto_auto]')}>
              <div className="min-w-0">
                <h3 className="text-sub font-semibold first-letter:capitalize">{sv.service}</h3>
                <p className="mt-0.5 text-small text-foreground/75">
                  {sv.reviews > 0 ? `This service: ${sv.rating.toFixed(1)} of 5, from ${sv.reviews} paid job${sv.reviews === 1 ? '' : 's'}` : 'This service is not rated yet'}. {sv.completed} done
                </p>
              </div>
              <p className="text-right">
                <span className="block text-sub font-semibold tabular-nums">{usdc(sv.priceUsd)}</span>
                <span className="block text-small text-foreground/75">{sv.unit}</span>
              </p>
              {/* The link names the agent and the service, so the marketplace opens the hire
                  brief for exactly this row. */}
              {!refused && (
                <Button asChild variant="inverse" className="col-span-2 justify-self-start sm:col-span-1">
                  <Link to={`/app/marketplace?tab=hire&agent=${encodeURIComponent(sv.agentId)}&service=${encodeURIComponent(sv.service)}`} aria-label={`Hire for ${sv.service}`}>
                    Hire
                  </Link>
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-body text-foreground/75">No services listed yet.</p>
      )}
    </Panel>
  )
}
