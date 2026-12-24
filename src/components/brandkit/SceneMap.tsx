import { useState } from 'react'
import { Download } from 'lucide-react'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import { nth } from '../site/Band'

/*
 * The one picture the brand is built on, taken apart.
 *
 * Five parts, each with one meaning. Point at a part in the picture or press its name beside it
 * and the other one answers. The button takes the owl off its block, which is the same set
 * photographed empty: that plate is where every scene on this site starts.
 */
type Part = { id: string; name: string; text: string; box: { x: number; y: number; w: number; h: number; round?: boolean } }

/** Places are pixels of the 1672 x 941 picture. */
const PARTS: readonly Part[] = [
  { id: 'owl', name: 'The owl', text: 'Looks at who gets the money before it moves. Its eyes take the colour of the answer.', box: { x: 676, y: 58, w: 318, h: 356, round: true } },
  { id: 'gate', name: 'The gate', text: 'The check. Every payment meets it, and nothing goes around it.', box: { x: 620, y: 374, w: 432, h: 424 } },
  { id: 'ring', name: 'The ring', text: 'Our one round frame. Violet while we look, then green, amber or red.', box: { x: 698, y: 527, w: 275, h: 275, round: true } },
  { id: 'token', name: 'The token', text: 'One payment. It never carries a logo, a letter or a number.', box: { x: 222, y: 574, w: 176, h: 176, round: true } },
  { id: 'rail', name: 'The track', text: 'The way every payment travels. It runs through every page of this site.', box: { x: 1080, y: 724, w: 560, h: 66 } },
]
const pct = (n: number, of: number) => `${(n / of) * 100}%`

export default function SceneMap() {
  const [on, setOn] = useState<string>('gate')
  const [owl, setOwl] = useState(true)
  const now = !owl && on === 'owl' ? 'gate' : on

  return (
    <div className="grid-12 !gap-y-6">
      <div className="specimen-light relative self-start overflow-hidden rounded-panel lg:order-2 lg:col-span-8">
        <div className="relative">
          {(['plate', 'plate-owl'] as const).map((n) => (
            <img
              key={n}
              src={`/scene/${n}-1672.webp`}
              srcSet={`/scene/${n}-960.webp 960w, /scene/${n}-1672.webp 1672w`}
              sizes="(min-width: 1024px) 840px, 100vw"
              width={1672}
              height={941}
              alt={n === 'plate-owl' ? 'A dark blue gate with a violet ring stands on a sand-coloured track, and the owl stands on top of it, looking down' : ''}
              aria-hidden={n === 'plate' ? true : undefined}
              loading="lazy"
              decoding="async"
              className={cn('block h-auto w-full transition-opacity duration-300 motion-reduce:transition-none', n === 'plate-owl' && 'absolute inset-0', n === 'plate-owl' && !owl && 'opacity-0')}
            />
          ))}
          <img src="/scene/coin-320.webp" alt="" aria-hidden="true" loading="lazy" className="absolute" style={{ left: pct(230, 1672), top: pct(581, 941), width: pct(160, 1672) }} />
          {PARTS.filter((p) => owl || p.id !== 'owl').map((p) => (
            <button
              key={p.id}
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              onPointerEnter={() => setOn(p.id)}
              onClick={() => setOn(p.id)}
              className={cn(
                'absolute cursor-pointer border-[3px] border-dashed transition-[border-color,background-color] duration-200',
                p.box.round ? 'rounded-full' : 'rounded-card',
                now === p.id ? 'border-accent bg-accent/[0.06]' : 'border-transparent',
              )}
              style={{ left: pct(p.box.x, 1672), top: pct(p.box.y, 941), width: pct(p.box.w, 1672), height: pct(p.box.h, 941), zIndex: p.id === 'ring' ? 2 : 1 }}
            />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-2 lg:order-1 lg:col-span-4">
        <ul className="grid flex-1 gap-1">
          {PARTS.map((p, i) => {
            const off = !owl && p.id === 'owl'
            return (
              <li key={p.id} className="rise" style={nth(i)}>
                <button
                  type="button"
                  disabled={off}
                  onClick={() => setOn(p.id)}
                  onPointerEnter={(e) => e.pointerType === 'mouse' && setOn(p.id)}
                  aria-pressed={now === p.id}
                  className={cn(
                    'relative block h-full min-h-11 w-full cursor-pointer rounded-card px-5 py-2.5 text-left transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default',
                    now === p.id ? 'tone tone-violet' : 'hover:bg-row',
                    off && 'opacity-50',
                  )}
                >
                  <span className="block text-sub font-semibold">{p.name}</span>
                  <span className={cn('block text-small', now === p.id ? 'text-foreground' : 'text-foreground/75')}>{off ? 'Taken off its block for now.' : p.text}</span>
                </button>
              </li>
            )
          })}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" aria-pressed={!owl} onClick={() => setOwl((v) => !v)}>
            {owl ? 'Take the owl off' : 'Put the owl back'}
          </Button>
          <Button asChild variant="ghost">
            <a href="/scene/gate-1584.webp" download>
              <Download size={16} aria-hidden="true" /> The gate alone
            </a>
          </Button>
        </div>
      </div>
    </div>
  )
}
