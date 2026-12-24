import { nth } from '../site/Band'
import { MECHANISMS } from './content'

/** Five words of the manifesto, and on the same line the part of the product each one names. The
 *  standard behind a part is for the reader who wants to check it, so it opens on demand. */
export function MechanismMap() {
  return (
    <div>
      {MECHANISMS.map((m, i) => (
        <details key={m.principle} className="fold group relative" style={nth(i)}>
          <span aria-hidden="true" className="draw-line absolute inset-x-0 top-0 h-px bg-border" style={nth(i)} />
          <summary className="grid-12 relative min-h-[96px] cursor-pointer list-none items-center !gap-y-1 rounded-card py-6 pr-16 transition-colors duration-200 hover:bg-row focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:pr-0 [&::-webkit-details-marker]:hidden">
            <span className="text-body text-foreground/85 lg:col-span-4 lg:text-title">{m.principle}</span>
            <span className="text-title font-semibold lg:col-span-4">{m.mechanism}</span>
            <span className="text-body text-foreground/85 lg:col-span-4 lg:pr-16">{m.gloss}</span>
            <span aria-hidden="true" className="absolute right-0 top-6 grid h-11 w-11 place-items-center rounded-full bg-secondary lg:top-[calc(50%-22px)]">
              <span className="absolute h-[2px] w-3.5 rounded bg-current" />
              <span className="fold-bar absolute h-3.5 w-[2px] rounded bg-current transition-[rotate] duration-300 ease-[var(--ease-enter)] motion-reduce:transition-none" />
            </span>
          </summary>
          <div className="grid-12 pb-8">
            <p className="max-w-[68ch] text-body text-foreground/85 lg:col-span-8 lg:col-start-5">{m.standard}</p>
          </div>
        </details>
      ))}
      <span aria-hidden="true" className="block h-px bg-border" />
    </div>
  )
}
