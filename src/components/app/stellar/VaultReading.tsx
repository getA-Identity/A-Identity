/**
 * One vault, read like an instrument: what the agent can do right now in one sentence, the numbers
 * behind it, and the day's limit as a length of rail with the token as far along it as was spent.
 *
 * Both vault screens draw their live values with this, so a vault on one network reads like a
 * vault on the other. It only draws: every number and every word comes from the caller's one read,
 * and `stamp` says which block or ledger that was. The picture repeats what the words under it say,
 * so nothing here depends on seeing it.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '../../../lib/utils'
import { Coin, Rail } from '../../site/Rail'
import { ObjectPicture } from '../../site/ObjectPicture'
import '../../../styles/vault.css'

export type ReadingFigure = { label: string; value: ReactNode; unit?: string; note?: ReactNode }

/** The first sentence is the answer, and what follows it is read after. */
function split(text: string): [string, string] {
  const at = text.search(/[.:] (?=[A-Z])/)
  return at < 0 ? [text, ''] : [text.slice(0, at + 1), text.slice(at + 2)]
}

export default function VaultReading({
  text,
  state,
  aside,
  figures,
  share,
  spent,
  spentLabel,
  limit,
  limitLabel,
  resets,
  foot,
  stamp,
  frozen = false,
}: {
  text: string
  /** The state in one word, and which money this is. */
  state: ReactNode
  aside?: ReactNode
  figures: readonly ReadingFigure[]
  /** 0 to 1, or null when there is no daily limit to be a share of. */
  share: number | null
  spent: ReactNode
  spentLabel: string
  limit: ReactNode
  limitLabel: string
  resets: ReactNode
  foot: ReactNode
  stamp: ReactNode
  /** The owner stopped this vault: the lever stands beside the words then, not the open safe. */
  frozen?: boolean
}) {
  const [answer, more] = split(text)
  const run = useRef<HTMLSpanElement>(null)
  // The token starts outside the block and rolls to its place once the values are there.
  const [roll, setRoll] = useState<{ at: string; turn: number }>({ at: '-120px', turn: 0 })
  const to = share ?? 0
  useEffect(() => {
    const width = run.current?.offsetWidth ?? 0
    setRoll({ at: `${to * 100}%`, turn: ((width * to + 120) / 28) * (180 / Math.PI) })
  }, [to])

  return (
    <section aria-label="Can the agent pay" className="vault-ink dark relative overflow-hidden rounded-[30px] bg-ink px-[var(--pad)] pt-7 text-cream sm:pt-9">
      <div className="grid gap-x-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="relative z-10 xl:pb-24">
          <div className="flex flex-wrap items-center gap-2">{state}</div>
          <p className="mt-5">
            <span className={cn('block font-semibold tracking-[-0.028em]', answer.length > 70 ? 'max-w-[34ch] text-[clamp(1.375rem,1.2rem+0.8vw,1.75rem)] leading-[1.18]' : 'max-w-[24ch] text-[clamp(1.5rem,1.2rem+1.3vw,2.125rem)] leading-[1.12]')}>{answer}</span>
            {more && <span className="mt-3 block max-w-[56ch] text-[17px] leading-relaxed text-cream/85">{more}</span>}
          </p>
          {aside && <p className="mt-3 max-w-[56ch] text-[16px] leading-relaxed text-cream/80">{aside}</p>}
          <dl className="mt-8 grid max-w-[460px] grid-cols-2 gap-x-6 gap-y-7 sm:gap-x-10">
            {figures.map((f) => (
              <div key={f.label} className="flex min-w-0 flex-col-reverse justify-end">
                <dt className="mt-1.5 max-w-[20ch] text-[15px] leading-snug text-cream/80">
                  {f.label}
                  {f.note && <span className="block text-cream/70">{f.note}</span>}
                </dt>
                <dd className="text-[28px] font-semibold leading-none tracking-[-0.03em] tabular-nums">
                  {f.value}
                  {f.unit && <span className="ml-1.5 text-[16px] font-medium tracking-normal text-cream/80">{f.unit}</span>}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        <div aria-hidden="true" className="vault-safe">
          <div>
            <ObjectPicture name={frozen ? 'switch' : 'safe'} decorative eager sizes="(min-width: 1280px) 640px, 380px" />
          </div>
        </div>
      </div>

      <div aria-hidden="true" className="vault-day">
        <Rail height={15} />
        <span className="absolute inset-0 overflow-visible">
          {share !== null && <span className="vault-day-stop" />}
          <span ref={run} className="vault-day-run" style={{ transform: `translateX(${roll.at})` }}>
            {to > 0 && <Rail height={15} className="vault-day-spent" />}
            <span className="vault-day-token" style={{ transform: `rotate(${roll.turn}deg)` }}>
              <Coin size={56} eager className="h-full w-full" />
            </span>
          </span>
        </span>
      </div>

      <dl className="mt-5 flex items-start justify-between gap-x-8 text-[15px] leading-snug">
        <div className="flex max-w-[34ch] flex-col-reverse justify-end">
          <dt className="mt-1 text-cream/80">{spentLabel}</dt>
          <dd className="text-[19px] font-semibold tracking-[-0.015em] tabular-nums">{spent}</dd>
        </div>
        <div className="flex shrink-0 flex-col-reverse justify-end text-right">
          <dt className="mt-1 max-w-[18ch] text-cream/80">{limitLabel}</dt>
          <dd className={cn('text-[19px] font-semibold tracking-[-0.015em] tabular-nums', share === null && 'text-warn')}>{limit}</dd>
        </div>
      </dl>
      <p className="mt-3 text-[15px] leading-snug text-cream/75">{resets}</p>

      <div className="mt-7 border-t border-white/15 py-5 text-[15px] leading-relaxed text-cream/80">
        {foot}
        <div className="mt-3">{stamp}</div>
      </div>
    </section>
  )
}
