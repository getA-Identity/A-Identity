import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { MEMBERSHIPS } from '../../lib/memberships'
import { nth } from '../site/Band'

/**
 * The networks, one per quarter of the frame, right under the quarters of the first screen.
 *
 * The marks are the networks' own files, unchanged and in their own colours, each with its name
 * in words. What runs on each of them differs, so each says how a check is paid there and opens
 * the page with its real payments, instead of leaving "live" to be read as "everything".
 */
const NETWORKS = [
  { name: 'Arc', mark: '/chains/arc.svg', to: '/proof/arc', text: 'Paid in USDC, and the network fee is USDC too.' },
  { name: 'Stellar', mark: '/chains/stellar.svg', to: '/proof/stellar', text: 'Paid in USDC. The buyer pays no network fee.' },
  { name: 'Celo', mark: '/chains/celo.svg', to: '/proof/celo', text: 'Paid in USDC, through the payment service Celo runs.' },
  { name: 'Base', mark: '/chains/base.svg', to: '/proof/base', text: "Paid in USDC, for now only through Circle's service." },
] as const

export default function ChainRow() {
  return (
    <section aria-label="Networks" className="band tone tone-white band-tight">
      <div className="frame">
        <div className="flex flex-wrap items-center justify-between gap-x-10 gap-y-2 pb-6">
          <h2 className="text-small font-medium text-foreground/75">Live on</h2>
          {MEMBERSHIPS.map((m) => (
            <a
              key={m.id}
              href={m.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2.5 rounded-md text-small text-foreground/80 underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <img src={m.mark.src} width={22} height={22} alt="" aria-hidden="true" loading="lazy" decoding="async" className="h-[22px] w-[22px]" />
              {m.label}
            </a>
          ))}
        </div>
        <ul className="grid gap-[var(--gap)] sm:grid-cols-2 lg:grid-cols-4">
          {NETWORKS.map((n, i) => (
            <li key={n.name} className="rise" style={nth(i)}>
              <Link
                to={n.to}
                className="group grid h-full grid-cols-[44px_minmax(0,1fr)] gap-x-4 rounded-panel bg-card p-5 transition-colors duration-200 hover:bg-row focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-ring sm:flex sm:flex-col sm:p-7"
              >
                <img src={n.mark} width={44} height={44} alt="" aria-hidden="true" loading="lazy" decoding="async" className="h-11 w-11 max-sm:row-span-2 max-sm:mt-1" />
                <span className="text-title font-semibold sm:mt-7 lg:mt-10">{n.name}</span>
                <span className="mt-1 text-body leading-snug text-foreground/80 sm:mt-2">{n.text}</span>
                <span className="mt-auto inline-flex items-center gap-2 pt-6 text-small font-medium text-accent max-sm:sr-only">
                  What runs there
                  <ArrowRight size={16} aria-hidden="true" className="transition-transform duration-200 ease-[var(--ease-enter)] group-hover:translate-x-1 motion-reduce:transition-none" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
