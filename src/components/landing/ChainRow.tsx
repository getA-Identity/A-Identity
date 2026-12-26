import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { MEMBERSHIPS } from '../../lib/memberships'
import ChainLogo from '../app/ChainLogo'
import { nth } from '../site/Band'

/**
 * Where a check is paid for: four networks, one per quarter of the frame, on the home page's third
 * floor.
 *
 * The marks are the networks' own files, unchanged and in their own colours, each on the white
 * disc it has everywhere on the site (two of them are too dark for the night and plum sets without
 * it) and with its name in words. The floor speaks about paying only: each card says how a check
 * is paid there and opens the page with its real payments.
 *
 * Under the cards stands one row per membership from lib/memberships.ts, on the same ground and
 * corner as a card: the program's own mark on the same white disc, its name in two lines, and one
 * link to the program's own page. On a phone it reads as the card after the last network. It is
 * not an item of the networks list, because a membership is not a place to pay.
 */
const NETWORKS = [
  { name: 'Arc', chain: 'arc-mainnet', to: '/proof/arc', text: 'In USDC. The buyer pays no network fee.' },
  { name: 'Stellar', chain: 'stellar', to: '/proof/stellar', text: 'In USDC. The buyer pays no network fee.' },
  { name: 'Celo', chain: 'celo', to: '/proof/celo', text: 'In USDC, through the payment service Celo runs.' },
  { name: 'Base', chain: 'base', to: '/proof/base', text: 'In USDC, through the payment service Circle runs. No payment has come that way yet.' },
] as const

export default function ChainRow() {
  return (
    <section aria-label="Networks" className="band tone tone-white band-tight">
      <div className="frame">
        <h2 className="pb-6 text-small font-medium text-foreground/75">Where a check is paid for</h2>
        <ul className="grid gap-[var(--gap)] sm:grid-cols-2 lg:grid-cols-4">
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
        {MEMBERSHIPS.map((m, i) => (
          <a
            key={m.id}
            href={m.href}
            target="_blank"
            rel="noopener noreferrer"
            className="rise group mt-[var(--gap)] flex items-center gap-x-4 rounded-panel bg-card p-5 transition-colors duration-200 hover:bg-row focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-ring sm:px-7"
            style={nth(NETWORKS.length + i)}
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-[#fff]" aria-hidden="true">
              <img src={m.mark.src} width={28} height={28} alt="" loading="lazy" decoding="async" className="size-7" />
            </span>
            <span className="min-w-0">
              <span className="block text-small leading-snug text-foreground/80">Member of the</span>
              <span className="block text-body font-semibold leading-snug">
                {m.org} {m.program}
              </span>
            </span>
            <span className="ml-auto inline-flex shrink-0 items-center gap-2 pl-4 text-small font-medium text-accent max-sm:sr-only">
              About the program
              <ArrowRight size={16} aria-hidden="true" className="transition-transform duration-200 ease-[var(--ease-enter)] group-hover:translate-x-1 motion-reduce:transition-none" />
            </span>
          </a>
        ))}
      </div>
    </section>
  )
}
