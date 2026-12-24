import { cn } from '../../lib/utils'
import { OBJECTS, type ObjectName } from './objects'

/** One of the six object pictures. Put it on an ink ground; there it has no edges. */
export function ObjectPicture({
  name,
  sizes = '(min-width: 1024px) 560px, 92vw',
  eager = false,
  decorative = false,
  className,
  style,
}: {
  name: ObjectName
  sizes?: string
  eager?: boolean
  decorative?: boolean
  className?: string
  style?: React.CSSProperties
}) {
  return (
    <img
      src={`/objects/${name}-860.webp`}
      srcSet={`/objects/${name}-860.webp 860w, /objects/${name}-1436.webp 1436w`}
      sizes={sizes}
      width={1436}
      height={1074}
      alt={decorative ? '' : OBJECTS[name].alt}
      draggable={false}
      decoding="async"
      loading={eager ? 'eager' : 'lazy'}
      className={cn('block w-full select-none', className)}
      style={style}
    />
  )
}

/** Height of the picture as a share of its width. */
const RATIO = 1074 / 1436

/**
 * An object standing on whatever is directly under it: the rail, or the foot of a block.
 *
 * The box it takes up in the page is the object's own, not the picture's, so it can be placed
 * and lined up like any other thing. `size` is how large it is drawn, as a share of the width it
 * is given, and is the same for all six: a plug lies long and flat and a lever stands tall, but
 * at one size they weigh the same.
 */
export function StandingObject({
  name,
  size = 0.5,
  align = 'center',
  sizes,
  eager,
  decorative,
  className,
}: {
  name: ObjectName
  size?: number
  align?: 'center' | 'right' | 'left'
  sizes?: string
  eager?: boolean
  decorative?: boolean
  className?: string
}) {
  const [l, r, t, b] = OBJECTS[name].box
  const k = size / Math.sqrt((r - l) * (b - t) * RATIO)
  const pct = (v: number) => `${(v * 100).toFixed(2)}%`
  const left = align === 'center' ? 0.5 - ((l + r) / 2) * k : align === 'right' ? 1 - r * k : -l * k
  // Only the object and the soft light around it are drawn, so two objects can stand close
  // together without one picture's empty border lying over the other.
  const fade = (dir: string, a: number, b: number) =>
    `linear-gradient(${dir}, transparent ${pct(Math.max(0, a - 0.15))}, #000 ${pct(Math.max(0, a - 0.03))}, #000 ${pct(Math.min(1, b + 0.03))}, transparent ${pct(Math.min(1, b + 0.15))})`
  return (
    <span className={cn('pointer-events-none relative block w-full', className)} style={{ paddingTop: pct((b - t) * RATIO * k) }}>
      <ObjectPicture
        name={name}
        sizes={sizes}
        eager={eager}
        decorative={decorative}
        className="absolute bottom-0 max-w-none"
        style={{ width: pct(k), left: pct(left), marginBottom: pct(-(1 - b) * RATIO * k - 0.004), maskImage: `${fade('to right', l, r)}, ${fade('to bottom', t, 1)}`, maskComposite: 'intersect', clipPath: `inset(0 0 ${pct(1 - b - 0.004)} 0)` }}
      />
    </span>
  )
}
