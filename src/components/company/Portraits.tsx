import { nth } from '../site/Band'
import { PEOPLE } from './people'

/**
 * Who stands behind the check. The violet line round a face is the gate's ring, drawn thin: it
 * closes round each of them as the card arrives.
 *
 * One card is one link, to that person's mail. The name stands beside the picture, so the picture
 * says nothing of its own to a screen reader. How the five stand is in styles/company.css: one row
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
            <span className="person-face">
              <span>
                <img
                  src={`/people/${p.picture}-240.webp`}
                  srcSet={`/people/${p.picture}-240.webp 240w, /people/${p.picture}-480.webp 480w`}
                  sizes="(min-width: 768px) 168px, 88px"
                  width={480}
                  height={480}
                  alt=""
                  draggable={false}
                  loading="lazy"
                  decoding="async"
                  className="block-pic"
                />
              </span>
              <svg viewBox="0 0 100 100" aria-hidden="true">
                <circle cx="50" cy="50" r="49" pathLength={1} />
              </svg>
            </span>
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
