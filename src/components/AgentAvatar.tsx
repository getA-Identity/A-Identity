import { useCallback, useState } from 'react'
import OwlMark, { type OwlVerdict } from './brand/OwlMark'
import { cn } from '../lib/utils'

/**
 * An agent's picture, and what we know about the agent, in one small tile.
 *
 * An agent with a picture of its own shows that picture, with a small owl on its corner. The
 * owl's eyes carry the state (OwlMark), and it stays on top of every picture: a logo must never
 * hide a risk signal.
 *
 * An agent without one wears our owl. From 56 px up that is the owl itself; below that the
 * picture turns to mush, so it is the drawn mark, and then the owl's own eyes carry the state
 * and no second owl is needed. The ground behind it has one of six fixed colours, none of them
 * green, amber or red, so two agents in a list can be told apart and a colour is never mistaken
 * for an answer. Who an agent is, is always written next to it as well.
 */
const CATEGORIES: { match: RegExp; tint: number }[] = [
  { match: /trad|financ|defi|invest/i, tint: 1 },
  { match: /research|data|analy/i, tint: 2 },
  { match: /content|writ|market/i, tint: 3 },
  { match: /dev|code|ops|engineer/i, tint: 4 },
  { match: /support|service|customer/i, tint: 5 },
]

function hash(s: string): number {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0
  return h
}

/** Below this the picture of the owl is too small to read, and the drawn mark takes over. */
const PICTURE_FROM = 56

export default function AgentAvatar({
  seed,
  category,
  size = 44,
  verdict,
  src,
  className = '',
}: {
  /** Address or token id. Only used to pick a ground colour when there is no category. */
  seed: string
  /** The agent's declared category. Free text, matched loosely. */
  category?: string
  size?: number
  /** Omitted when nothing has been decided yet, and then no state is shown. */
  verdict?: OwlVerdict
  /** An uploaded logo (small data: URL). When present it wins over the owl. */
  src?: string | null
  className?: string
}) {
  // Without a category the colour still has to be stable per agent, so two rows never swap
  // colours between renders.
  const tint = (category ? CATEGORIES.find((c) => c.match.test(category))?.tint : undefined) ?? (hash(seed) % 6) + 1

  // Which picture has already failed, by address rather than by a yes or no: a new logo must get
  // a fresh try instead of inheriting the last one's fate.
  const [failed, setFailed] = useState<string | null>(null)
  const noteIfBroken = useCallback((node: HTMLImageElement | null) => {
    // A saved page can finish failing before React attaches onError, so ask the element itself.
    if (node && node.complete && node.naturalWidth === 0) setFailed(node.getAttribute('src'))
  }, [])

  const own = src && src !== failed ? src : null
  const drawn = !own && size < PICTURE_FROM
  const badge = Math.max(18, Math.round(size * 0.42))

  return (
    <div className={cn('relative shrink-0 rounded-[28%]', className)} style={{ width: size, height: size }}>
      {own ? (
        <img
          key={own}
          src={own}
          ref={noteIfBroken}
          onError={() => setFailed(own)}
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          className="h-full w-full rounded-[28%] object-cover"
        />
      ) : (
        <div
          aria-hidden="true"
          className="relative grid h-full w-full place-items-center overflow-hidden rounded-[28%]"
          style={{ background: `color-mix(in srgb, var(--cat-${tint}) 26%, #cfc8c5)` }}
        >
          {drawn ? (
            <OwlMark verdict={verdict ?? 'neutral'} size={Math.round(size * 0.8)} />
          ) : (
            <img
              src="/owl/neutral-260.webp"
              srcSet="/owl/neutral-260.webp 260w, /owl/neutral-520.webp 520w"
              sizes={`${Math.round(size * 1.24)}px`}
              alt=""
              draggable={false}
              loading="lazy"
              decoding="async"
              className="absolute left-1/2 top-[10%] h-auto w-[124%] max-w-none -translate-x-1/2 select-none"
            />
          )}
        </div>
      )}

      {verdict && !drawn && (
        // The ring is the surface it lies on, so the owl reads as lifted off the picture.
        <span
          className="absolute -bottom-0.5 -right-0.5 grid place-items-center rounded-full bg-sand ring-2 ring-card"
          style={{ width: badge, height: badge }}
        >
          <OwlMark verdict={verdict} size={Math.round(badge * 0.8)} />
        </span>
      )}
    </div>
  )
}
