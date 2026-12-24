import { Link } from 'react-router-dom'
import { type ChainId } from '../../lib/chains'
import { cn } from '../../lib/utils'
import ChainLogo from '../app/ChainLogo'

/**
 * Where the check looks. The same address exists on many networks, so the page says which one it
 * reads and offers the others in the same place on every check page. The words say which one
 * costs something, because that is the one thing to know before following it.
 */
const NETWORKS: readonly { to: string; id: ChainId; name: string; paid?: boolean }[] = [
  { to: '/check/arbitrum', id: 'arbitrum', name: 'Arbitrum One' },
  { to: '/check/robinhood', id: 'rhchain', name: 'Robinhood Chain' },
  { to: '/check/algorand', id: 'algorand', name: 'Algorand' },
  { to: '/check/celo', id: 'celo', name: 'Celo', paid: true },
]

export default function Networks({ at, frontDoor = false }: { at: string; /** /check itself: the network is this one, the page is not. */ frontDoor?: boolean }) {
  return (
    <nav aria-label="Network" className="mt-4 grid grid-cols-[auto_auto] items-center justify-start gap-x-1 sm:flex sm:flex-wrap lg:max-xl:gap-x-0">
      <span aria-hidden="true" className="mr-2 text-small text-foreground/80 max-sm:col-span-2 max-sm:pb-1 lg:max-xl:mr-0.5">
        Network
      </span>
      {NETWORKS.map((n) => {
        const here = n.to === at
        return (
          <Link
            key={n.to}
            to={n.to}
            aria-current={!here ? undefined : frontDoor ? 'true' : 'page'}
            className={cn(
              'inline-flex min-h-11 items-center gap-2 rounded-full pl-2 pr-3 text-small leading-tight transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring lg:max-xl:px-2.5',
              here ? 'bg-foreground/[0.1] font-medium text-foreground' : 'text-foreground/80 hover:bg-foreground/[0.06] hover:text-foreground',
            )}
          >
            <ChainLogo id={n.id} size={28} className="lg:max-xl:hidden" />
            <span data-names="">{n.name}</span>
            {n.paid && <span className="-ml-1 text-foreground/80">(paid)</span>}
          </Link>
        )
      })}
    </nav>
  )
}
