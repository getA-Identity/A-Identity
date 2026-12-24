import { cn } from '../../lib/utils'
import { passkeyNetworkInfo, type PasskeyNetwork } from '../../lib/stellar/passkey'

/**
 * Mainnet or testnet, chosen in the open. The choice lives in the URL (?network=testnet),
 * so a link to the testnet page stays on testnet, and each side says in words what it
 * costs: real money in dust amounts, or none at all.
 *
 * On a phone two such pairs of words do not fit side by side, so the cost of the chosen side
 * stands under the switch there. A screen reader hears it on the button either way.
 */
const SIDES: { net: PasskeyNetwork; title: string; note: string }[] = [
  { net: 'stellar:pubnet', title: 'Mainnet', note: 'Real money' },
  { net: 'stellar:testnet', title: 'Testnet', note: 'No real money' },
]

export default function NetworkSwitch({ value, onChange, disabled }: { value: PasskeyNetwork; onChange: (net: PasskeyNetwork) => void; disabled?: boolean }) {
  const at = SIDES.findIndex((s) => s.net === value)
  return (
    <div className="max-w-[480px] lg:max-w-[calc((100%+var(--gap))*6/7-var(--gap))] min-[1200px]:max-w-[calc((100%+var(--gap))*5/7-var(--gap))]">
      <div role="radiogroup" aria-label="Stellar network" className="relative grid h-[52px] grid-cols-2 rounded-full bg-secondary p-1">
        <span
          aria-hidden="true"
          className={cn('absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full bg-foreground transition-[translate] duration-300 ease-[var(--ease-enter)] motion-reduce:transition-none', at === 1 && 'translate-x-full')}
        />
        {SIDES.map((s) => {
          const on = s.net === value
          return (
            <button
              key={s.net}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled}
              onClick={() => !on && onChange(s.net)}
              title={passkeyNetworkInfo(s.net).label}
              className={cn(
                'relative flex h-11 min-w-0 items-center justify-center gap-2 rounded-full px-3 transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50',
                on ? 'text-background' : 'hover:bg-foreground/[0.08]',
              )}
            >
              <span className="text-base font-semibold">{s.title}</span>
              <span className={cn('sr-only text-small sm:not-sr-only sm:whitespace-nowrap', on ? 'opacity-85' : 'text-foreground/80')}>{s.note}</span>
            </button>
          )
        })}
      </div>
      <p aria-hidden="true" className="mt-3 text-small text-foreground/80 sm:hidden">
        {SIDES[at]?.note}
      </p>
    </div>
  )
}
