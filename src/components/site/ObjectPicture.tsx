import { cn } from '../../lib/utils'
import { OBJECTS, type ObjectName } from './objects'

/** One of the six object pictures. Put it on an ink surface (bg-ink); there it has no edges. */
export function ObjectPicture({
  name,
  sizes = '(min-width: 1024px) 560px, 92vw',
  eager = false,
  decorative = false,
  className,
}: {
  name: ObjectName
  sizes?: string
  eager?: boolean
  decorative?: boolean
  className?: string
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
    />
  )
}
