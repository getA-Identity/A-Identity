import type { ReactNode } from 'react'
import { nth } from '../site/Band'
import { cn } from '../../lib/utils'
import { PEOPLE } from './people'

/**
 * The brand's ring round a disc, and whatever stands on the disc. `className` sets how wide it
 * stands where the place does not say so itself.
 */
export function Ringed({ children, className, disc }: { children: ReactNode; className?: string; disc?: string }) {
  return (
    <span className={cn('person-face', className)}>
      <span className={disc}>{children}</span>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="49" pathLength={1} />
      </svg>
    </span>
  )
}

/**
 * One of us in the ring. `picture` names the two files under public/people, and `sizes` says how
 * wide the face stands, so the browser takes the smaller file where that is enough. The name stands
 * beside the picture, so the picture says nothing of its own to a screen reader.
 */
export function Face({ picture, sizes, className }: { picture: string; sizes: string; className?: string }) {
  return (
    <Ringed className={className}>
      <img
        src={`/people/${picture}-240.webp`}
        srcSet={`/people/${picture}-240.webp 240w, /people/${picture}-480.webp 480w`}
        sizes={sizes}
        width={480}
        height={480}
        alt=""
        draggable={false}
        loading="lazy"
        decoding="async"
        className="block-pic"
      />
    </Ringed>
  )
}

/**
 * Who stands behind the check. The violet line round a face is the gate's ring, drawn thin: it
 * closes round each of them as the card arrives.
 *
 * One card is one link, to that person's mail. How the five stand is in styles/company.css: one row
 * on a wide window, three over two on a tablet, a list on a phone, and always five equal cards.
 */
export function Portraits() {
  return (
    <ul className="people">
      {PEOPLE.map((p, i) => (
        <li key={p.address}>
          <a
            href={`mailto:${p.address}`}
            style={nth(i)}
            className="person rise block-hit group rounded-panel bg-card text-card-foreground hover:bg-row focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-ring"
          >
            <Face picture={p.picture} sizes="(min-width: 768px) 168px, 88px" />
            <span className="person-words">
              <span className="block text-sub font-semibold">{p.name}</span>
              <span className="mt-1 block text-body text-card-foreground/75">{p.role}</span>
              <span className="person-mail break-hash text-small font-medium underline decoration-current/40 underline-offset-4 group-hover:decoration-current">{p.address}</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  )
}
