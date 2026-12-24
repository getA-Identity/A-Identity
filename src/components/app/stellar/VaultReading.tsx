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

/** Longer than this and the answer no longer fits the large type in three lines. */
const LARGE = 72

/**
 * The first sentence is the answer, and what follows it is read after. A long first sentence is
 * cut at its first comma after the point, and the rest of it goes on in the smaller type.
 */
function split(text: string): [string, string] {
  const at = text.search(/[.:] (?=[A-Z])/)
  const [first, rest] = at < 0 ? [text, ''] : [text.slice(0, at + 1), text.slice(at + 2)]
  const comma = first.indexOf(', ', 40)
  if (first.length <= LARGE || comma < 0) return [first, rest]
  const tail = first.slice(comma + 2)
  return [`${first.slice(0, comma)}.`, `${tail[0].toUpperCase()}${tail.slice(1)}${rest ? ` ${rest}` : ''}`]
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
    <section aria-label="Can the agent pay" className="vault-ink tone tone-ink relative overflow-hidden rounded-panel px-[var(--pad)] pt-7 sm:pt-8">
      <div className="grid gap-x-6 xl:grid-cols-[minmax(0,1fr)_392px]">
        <div className="relative z-10 xl:pb-24">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h3 className="text-body font-medium text-foreground/80">May the agent pay right now?</h3>
            <span className="flex flex-wrap items-center gap-2">{state}</span>
          </div>
          <p className="mt-4">
            <span className={cn('block font-semibold [text-wrap:balance]', answer.length > LARGE ? 'max-w-[32ch] text-title' : 'max-w-[20ch] text-section')}>{answer}</span>
            {more && <span className="mt-4 block max-w-[52ch] text-body text-foreground/85">{more}</span>}
          </p>
          {aside && <p className="mt-3 max-w-[52ch] text-body text-foreground/80">{aside}</p>}
          <dl className="mt-8 grid max-w-[460px] grid-cols-2 gap-x-6 gap-y-7 sm:gap-x-10">
            {figures.map((f) => (
              <div key={f.label} className="flex min-w-0 flex-col-reverse justify-end">
                <dt className="mt-1.5 max-w-[20ch] text-small leading-snug text-foreground/80">
                  {f.label}
                  {f.note && <span className="block text-foreground/75">{f.note}</span>}
                </dt>
                <dd className="text-title font-semibold tabular-nums">
                  {f.value}
                  {f.unit && <span className="ml-1.5 text-body font-medium text-foreground/80">{f.unit}</span>}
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

      <dl className="mt-5 flex items-start justify-between gap-x-8 text-small leading-snug">
        <div className="flex max-w-[34ch] flex-col-reverse justify-end">
          <dt className="mt-1 text-foreground/80">{spentLabel}</dt>
          <dd className="text-sub font-semibold tabular-nums">{spent}</dd>
        </div>
        <div className="flex shrink-0 flex-col-reverse justify-end text-right">
          <dt className="mt-1 max-w-[18ch] text-foreground/80">{limitLabel}</dt>
          <dd className={cn('text-sub font-semibold tabular-nums', share === null && 'text-warn')}>{limit}</dd>
        </div>
      </dl>
      <p className="mt-3 text-small leading-snug text-foreground/75">{resets}</p>

      <div className="mt-6 border-t border-border py-5 text-small text-foreground/80">
        {foot}
        <div className="mt-3">{stamp}</div>
      </div>
    </section>
  )
}
