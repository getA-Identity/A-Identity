import { Link } from 'react-router-dom'
import { cn } from '../../lib/utils'

/**
 * Where the check looks. A quiet row under the field: most visitors never need it. The words say
 * which one costs something, because that is the one thing to know before following it.
 */
const NETWORKS = [
  { to: '/check/arbitrum', name: 'Arbitrum One' },
  { to: '/check/robinhood', name: 'Robinhood Chain' },
  { to: '/check/algorand', name: 'Algorand' },
  { to: '/check/celo', name: 'Celo', paid: true },
] as const

export default function Networks({ at, frontDoor = false }: { at: (typeof NETWORKS)[number]['to']; /** /check itself: the network is this one, the page is not. */ frontDoor?: boolean }) {
  return (
    <nav aria-label="Network" className="-ml-2.5 mt-2 flex flex-wrap items-center">
      {NETWORKS.map((n) => {
        const here = n.to === at
        return (
          <Link
            key={n.to}
            to={n.to}
            aria-current={!here ? undefined : frontDoor ? 'true' : 'page'}
            className={cn(
              'inline-flex min-h-11 items-center gap-2 rounded-full px-2.5 text-[15px] transition-colors duration-150 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
              here ? 'font-medium text-foreground' : 'text-foreground/75',
            )}
          >
            <span aria-hidden="true" className={cn('h-2.5 w-2.5 rounded-full border-2', here ? 'border-accent bg-accent dark:border-[#a884ff] dark:bg-[#a884ff]' : 'border-foreground/35')} />
            {n.name}
            {'paid' in n && <span className="-ml-1 text-foreground/75">(paid)</span>}
          </Link>
        )
      })}
    </nav>
  )
}
