import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { MEMBERSHIPS } from '../../lib/memberships'

/**
 * One quiet line under the first screen: the networks we are live on, and the program that
 * admitted us.
 *
 * The marks are the networks' own files, unchanged and in their own colours, each with its name
 * in words. What runs on each of them differs, so the line ends in the page that says exactly
 * that instead of leaving "live" to be read as "everything".
 */
const NETWORKS = [
  { name: 'Arc', mark: '/chains/arc.svg' },
  { name: 'Stellar', mark: '/chains/stellar.svg' },
  { name: 'Celo', mark: '/chains/celo.svg' },
  { name: 'Base', mark: '/chains/base.svg' },
] as const

export default function ChainRow() {
  return (
    <section aria-label="Networks" className="w-full bg-background px-5 pb-8 pt-10 text-foreground sm:px-8 lg:pb-6 lg:pt-9">
      <div className="mx-auto flex max-w-[1336px] flex-wrap items-center justify-between gap-x-12 gap-y-7">
        <div className="flex flex-wrap items-center gap-x-9 gap-y-5">
          <h2 className="w-full text-[15px] font-medium text-foreground/70 sm:w-auto">Live on</h2>
          <ul className="grid w-full grid-cols-2 items-center gap-x-9 gap-y-4 sm:flex sm:w-auto">
            {NETWORKS.map((n) => (
              <li key={n.name} className="flex items-center gap-2.5 text-lg font-medium tracking-[-0.01em]">
                <img src={n.mark} width={28} height={28} alt="" aria-hidden="true" loading="lazy" decoding="async" className="h-7 w-7" />
                {n.name}
              </li>
            ))}
          </ul>
          <Link
            to="/proof"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md text-[15px] font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring dark:text-[#b79cff]"
          >
            What runs on each <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
        {MEMBERSHIPS.map((m) => (
          <a
            key={m.id}
            href={m.href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2.5 rounded-md text-[15px] text-foreground/75 underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <img src={m.mark.src} width={24} height={24} alt="" aria-hidden="true" loading="lazy" decoding="async" className="h-6 w-6" />
            {m.label}
          </a>
        ))}
      </div>
    </section>
  )
}
