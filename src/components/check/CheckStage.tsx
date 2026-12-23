import { useRef, useState, type ReactNode, type Ref } from 'react'
import { cn } from '../../lib/utils'
import { type GateState } from '../site/Gate'
import { Coin, Rail } from '../site/Rail'
import { DisplayHeading, Lede } from '../ui/display'
import { CheckGate } from './CheckGate'
import '../../styles/check.css'

/**
 * The first screen of every check page: the page is the gate.
 *
 * On the left the question, one sentence and the field; on the right the gate, on the rail that
 * runs under both. The examples stand on that rail as tokens, so pressing one sends that very
 * token into the window. On a phone the order is field, examples, gate, and the answer follows
 * under the rail.
 */
export type StageToken = {
  label: string
  /** What goes into the field. Null while the page is still asking the server for it. */
  value: string | null
}

export default function CheckStage({
  title,
  lede,
  children,
  tokens,
  tokensLabel = 'Or press one of these',
  active,
  onToken,
  disabled = false,
  gate,
  words,
  run,
  gateRef,
}: {
  title: ReactNode
  lede: ReactNode
  /** The form. */
  children: ReactNode
  tokens: readonly StageToken[]
  tokensLabel?: string
  /** What is being checked now, as it stands in the field. */
  active: string | null
  onToken: (value: string) => void
  disabled?: boolean
  gate: GateState
  words: string
  run: number
  gateRef?: Ref<HTMLDivElement>
}) {
  const coins = useRef(new Map<string, HTMLElement>())
  const free = useRef<HTMLLIElement>(null)
  const [away, setAway] = useState(false)

  const spot = () => {
    const coin = active === null ? undefined : coins.current.get(active)
    if (coin) return { el: coin, dropped: false }
    return free.current ? { el: free.current, dropped: true } : null
  }

  return (
    <header className="check-stage relative w-full overflow-x-clip bg-background text-foreground">
      <div className="mx-auto grid w-full max-w-[1224px] gap-x-10 px-5 sm:px-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div className="flex min-w-0 flex-col self-stretch pb-9 pt-9 sm:pt-12 lg:pb-0 lg:pt-14">
          <DisplayHeading size="display" className="max-w-[15ch]">
            {title}
          </DisplayHeading>
          <Lede className="mt-4 max-w-[46ch]">{lede}</Lede>
          <div className="mt-7">{children}</div>
          <div className="mt-5 lg:mt-auto lg:pt-8">
            <p id="check-examples" className="mb-2.5 text-[15px] text-foreground/75 lg:sr-only">
              {tokensLabel}
            </p>
            <ul aria-labelledby="check-examples" className="check-tokens">
              {tokens.map((t) => {
                const gone = t.value === null || (away && t.value === active)
                return (
                  <li key={t.label}>
                    <button
                      type="button"
                      disabled={disabled || t.value === null}
                      onClick={() => t.value !== null && onToken(t.value)}
                      className="check-token group cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
                    >
                      <span
                        ref={(el) => {
                          if (t.value === null) return
                          if (el) coins.current.set(t.value, el)
                          else coins.current.delete(t.value)
                        }}
                        aria-hidden="true"
                        className="check-token-coin z-[1]"
                      >
                        <span className={cn('absolute bottom-[-3%] left-[14%] hidden h-[7%] w-[72%] rounded-[50%] bg-black/30 blur-[5px] lg:block', gone && 'opacity-0')} />
                        <span className={cn('absolute inset-0 rounded-full border-2 border-dashed border-foreground/25', !gone && 'opacity-0')} />
                        <span
                          className={cn(
                            'absolute inset-0 transition-[rotate,translate] duration-300 ease-[var(--ease-enter)] motion-reduce:transition-none',
                            gone ? 'opacity-0' : 'group-enabled:group-hover:[rotate:14deg] lg:group-enabled:group-hover:[translate:5%_0]',
                          )}
                        >
                          <Coin size={128} eager className="h-full w-full" />
                        </span>
                      </span>
                      <span className="text-[15px] font-medium leading-tight">{t.label}</span>
                    </button>
                  </li>
                )
              })}
              <li ref={free} aria-hidden="true" className="check-token-spot" />
            </ul>
          </div>
        </div>
        <div ref={gateRef} className="flex justify-center lg:justify-end">
          <CheckGate state={gate} words={words} run={run} spot={spot} onAway={setAway} />
        </div>
      </div>
      <Rail height="calc(38 * var(--u))" />
      <div className="h-6" />
    </header>
  )
}
