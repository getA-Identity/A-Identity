import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { MEMBERSHIPS } from '../../lib/memberships'
import ChainLogo from '../app/ChainLogo'
import { nth } from '../site/Band'

/**
 * The networks, one per quarter of the frame, right under the quarters of the first screen.
 *
 * The marks are the networks' own files, unchanged and in their own colours, each on the white
 * disc it has everywhere on the site (two of them are too dark for the night and plum sets without
 * it) and with its name in words. These are four of the six networks where our checks are paid
 * for, and the heading says so: where a receiver can be checked is another list, so it has its own
 * line under the cards. Each card says how a check is paid there and opens the page with its real payments.
 */
const NETWORKS = [
  { name: 'Arc', chain: 'arc-mainnet', to: '/proof/arc', text: 'In USDC. The buyer pays no network fee.' },
  { name: 'Stellar', chain: 'stellar', to: '/proof/stellar', text: 'In USDC. The buyer pays no network fee.' },
  { name: 'Celo', chain: 'celo', to: '/proof/celo', text: 'In USDC, through the payment service Celo runs.' },
  { name: 'Base', chain: 'base', to: '/proof/base', text: "Only through Circle's service for now. No payment has come that way yet." },
] as const

export default function ChainRow() {
  return (
    <section aria-label="Networks" className="band tone tone-white band-tight">
      <div className="frame">
        {/* The membership comes last in the page, so on a phone it is not read as the first network.
            From 640 px it stands at the end of the heading's line. */}
        <div className="grid sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-10">
          <h2 className="self-center pb-6 text-small font-medium text-foreground/75">Our checks are paid for on six networks. Here are four.</h2>
          <ul className="grid gap-[var(--gap)] sm:col-span-2 sm:grid-cols-2 lg:grid-cols-4">
            {NETWORKS.map((n, i) => (
              <li key={n.name} className="rise" style={nth(i)}>
                <Link
                  to={n.to}
                  className="group grid h-full grid-cols-[44px_minmax(0,1fr)] gap-x-4 rounded-panel bg-card p-5 transition-colors duration-200 hover:bg-row focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-ring sm:flex sm:flex-col sm:p-7"
                >
                  <ChainLogo id={n.chain} size={44} className="max-sm:row-span-2 max-sm:mt-1" />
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
          <p className="pt-6 text-body leading-snug text-foreground/80 sm:col-span-2">
            You can check a receiver on <span data-names>Arbitrum One, Robinhood Chain and Algorand</span>, and an agent by its number on Arc, Base and Celo too.{' '}
            <Link
              to="/check"
              className="whitespace-nowrap rounded font-medium text-accent underline decoration-1 underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              Check a receiver
            </Link>
          </p>
          <div className="pt-4 sm:col-start-2 sm:row-start-1 sm:pb-6 sm:pt-0">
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
        </div>
      </div>
    </section>
  )
}
