import { useState } from 'react'
import { cn } from '../../lib/utils'

/*
 * The one picture the brand is built on, taken apart.
 *
 * Five parts, each with one meaning. Point at a part in the picture or at its name beside it and
 * the other one answers. The second button takes the owl off its block, which is the same set
 * photographed empty: that plate is where every scene on this site starts.
 */
type Part = { id: string; name: string; text: string; box: { x: number; y: number; w: number; h: number; round?: boolean } }

/** Places are pixels of the 1672 x 941 picture. */
const PARTS: readonly Part[] = [
  { id: 'owl', name: 'The owl', text: 'Looks at every payee before the money moves. Its eyes take the colour of the answer.', box: { x: 676, y: 58, w: 318, h: 356, round: true } },
  { id: 'gate', name: 'The gate', text: 'The check. Every payment meets it, and nothing goes around it.', box: { x: 620, y: 374, w: 432, h: 424 } },
  { id: 'ring', name: 'The ring', text: 'Our one round frame. Violet while we look, then green, amber or red.', box: { x: 698, y: 527, w: 275, h: 275, round: true } },
  { id: 'token', name: 'The token', text: 'One payment. It never carries a logo, a letter or a number.', box: { x: 222, y: 574, w: 176, h: 176, round: true } },
  { id: 'rail', name: 'The rail', text: 'The way every payment travels. It runs through every page of this site.', box: { x: 1080, y: 724, w: 560, h: 66 } },
]
const pct = (n: number, of: number) => `${(n / of) * 100}%`

export default function SceneMap() {
  const [on, setOn] = useState<string>('gate')
  const [owl, setOwl] = useState(true)
  const parts = owl ? PARTS : PARTS.filter((p) => p.id !== 'owl')
  const now = parts.find((p) => p.id === on) ?? parts[0]

  return (
    <div className="overflow-hidden rounded-[32px] bg-[#f2f2ee] text-ink ring-1 ring-ink/10 sm:rounded-[44px]">
      <div className="relative">
        {(['plate', 'plate-owl'] as const).map((n) => (
          <img
            key={n}
            src={`/scene/${n}-1672.webp`}
            srcSet={`/scene/${n}-960.webp 960w, /scene/${n}-1672.webp 1672w`}
            sizes="(min-width: 1224px) 1160px, 100vw"
            width={1672}
            height={941}
            alt={n === 'plate-owl' ? 'A dark blue gate with a violet ring stands on a sand-coloured rail, and the owl stands on top of it, looking down' : ''}
            aria-hidden={n === 'plate' ? true : undefined}
            loading="lazy"
            decoding="async"
            className={cn('block h-auto w-full transition-opacity duration-300 motion-reduce:transition-none', n === 'plate-owl' && 'absolute inset-0', n === 'plate-owl' && !owl && 'opacity-0')}
          />
        ))}
        <img src="/scene/coin-320.webp" alt="" aria-hidden="true" loading="lazy" className="absolute" style={{ left: pct(230, 1672), top: pct(581, 941), width: pct(160, 1672) }} />
        {parts.map((p) => (
          <button
            key={p.id}
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onPointerEnter={() => setOn(p.id)}
            onClick={() => setOn(p.id)}
            className={cn(
              'absolute border-[3px] border-dashed transition-[border-color,background-color] duration-200',
              p.box.round ? 'rounded-full' : 'rounded-[22px]',
              now.id === p.id ? 'border-accent bg-accent/[0.06]' : 'border-transparent',
            )}
            style={{ left: pct(p.box.x, 1672), top: pct(p.box.y, 941), width: pct(p.box.w, 1672), height: pct(p.box.h, 941), zIndex: p.id === 'ring' ? 2 : 1 }}
          />
        ))}
      </div>
      <div className="grid gap-x-10 gap-y-4 border-t border-ink/10 px-6 pb-8 pt-6 sm:px-10 lg:grid-cols-[auto_1fr] lg:items-center lg:py-7">
        <ul className="flex flex-wrap gap-1.5">
          {parts.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => setOn(p.id)}
                aria-pressed={now.id === p.id}
                className={cn(
                  'min-h-11 rounded-full px-4 text-base font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2',
                  now.id === p.id ? 'bg-ink text-cream' : 'text-ink/80 hover:bg-ink/[0.07]',
                )}
              >
                {p.name}
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-col items-start justify-between gap-x-8 gap-y-3 sm:flex-row sm:items-center">
          <p aria-live="polite" className="min-h-[3.2em] max-w-[44ch] text-lg leading-snug text-ink/85 lg:min-h-0">
            {now.text}
          </p>
          <button
            type="button"
            onClick={() => setOwl((v) => !v)}
            aria-pressed={!owl}
            className="min-h-11 shrink-0 rounded-full bg-ink/[0.07] px-5 text-[15px] font-medium text-ink transition-colors hover:bg-ink/[0.14] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
          >
            {owl ? 'Take the owl off' : 'Put the owl back'}
          </button>
        </div>
      </div>
    </div>
  )
}
