import { Link } from 'react-router-dom'
import { Skeleton } from '../../ui/skeleton'
import { Button } from '../../ui/button'
import { DisplayHeading } from '../../ui/display'
import type { CatalogService } from './types'

/** What this agent sells, one row per service, each with its own way to hire. */
export default function Services({ services, payments }: { services: CatalogService[] | null; payments: string[] }) {
  return (
    <section id="services" aria-labelledby="services-title" className="scroll-mt-24">
      <DisplayHeading size="sub" as="h2" id="services-title">
        What it sells
      </DisplayHeading>
      <p className="mt-2 max-w-[62ch] text-base leading-relaxed text-foreground/80">
        Hiring locks USDC in the on-chain escrow. Paid through: {payments.join(' or ')}.
      </p>
      {services == null ? (
        <ul className="mt-5 border-t border-foreground/15" aria-label="Reading the services">
          {[0, 1].map((i) => (
            <li key={i} className="border-b border-foreground/15 py-5">
              <Skeleton className="h-7 w-full max-w-[420px]" />
            </li>
          ))}
        </ul>
      ) : services.length > 0 ? (
        <ul className="mt-5 border-t border-foreground/15">
          {services.map((sv) => (
            <li key={`${sv.agentId}-${sv.service}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-3 border-b border-foreground/15 py-5 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
              <div className="min-w-0">
                <h3 className="text-[19px] font-semibold tracking-[-0.018em] first-letter:capitalize">{sv.service}</h3>
                <p className="mt-0.5 text-[15px] text-foreground/75">
                  {sv.reviews > 0 ? `Rated ${sv.rating.toFixed(1)} (${sv.reviews})` : 'No reviews yet'}, {sv.completed} completed
                </p>
              </div>
              <p className="text-right">
                <span className="block text-[19px] font-semibold tabular-nums">{sv.priceUsd.toFixed(2)} USDC</span>
                <span className="block text-[15px] text-foreground/75">{sv.unit}</span>
              </p>
              {/* The link names the agent and the service, so the marketplace opens the hire
                  brief for exactly this row. */}
              <Button asChild variant="secondary" className="col-span-2 justify-self-start sm:col-span-1">
                <Link to={`/app/marketplace?tab=hire&agent=${encodeURIComponent(sv.agentId)}&service=${encodeURIComponent(sv.service)}`} aria-label={`Hire for ${sv.service}`}>
                  Hire
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-[17px] text-foreground/75">No services listed yet.</p>
      )}
    </section>
  )
}
