import { cn } from '../../lib/utils'
import { passkeyNetworkInfo, type PasskeyNetwork } from '../../lib/stellar/passkey'

/**
 * Mainnet or testnet, chosen in the open. The choice lives in the URL (?network=testnet),
 * so a link to the testnet page stays on testnet, and each side says in words what it
 * costs: real money in dust amounts, or none at all.
 */
const SIDES: { net: PasskeyNetwork; title: string; note: string }[] = [
  { net: 'stellar:pubnet', title: 'Mainnet', note: 'Real money' },
  { net: 'stellar:testnet', title: 'Testnet', note: 'No real money' },
]

export default function NetworkSwitch({ value, onChange, disabled }: { value: PasskeyNetwork; onChange: (net: PasskeyNetwork) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Stellar network" className="grid w-full max-w-[460px] grid-cols-2 gap-1.5 rounded-[26px] bg-foreground/[0.07] p-1.5">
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
              'flex min-w-0 items-center gap-3 rounded-[20px] px-4 py-3 text-left transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 sm:px-5',
              on ? 'bg-foreground text-background' : 'hover:bg-foreground/[0.06]',
            )}
          >
            <span aria-hidden="true" className={cn('hidden h-3 w-3 shrink-0 rounded-full border-2 sm:block', on ? 'border-current bg-current' : 'border-foreground/45')} />
            <span className="min-w-0">
              <span className="block text-[17px] font-semibold">{s.title}</span>
              <span className={cn('block text-[14px] leading-snug', on ? 'opacity-85' : 'text-foreground/75')}>{s.note}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
