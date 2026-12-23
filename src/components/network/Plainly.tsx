import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { DisplayHeading } from '../ui/display'

/**
 * "Stated plainly": the limits of a network page in one ink block, in the open. Both network
 * pages end with it, so a reader who scrolls to the end leaves with what is ours, what is not
 * and what still runs on a testnet.
 */
export default function Plainly({ items, link }: { items: readonly { key: string; says: ReactNode }[]; link: { to: string; label: string } }) {
  return (
    <div className="grid gap-x-16 gap-y-6 rounded-[32px] bg-ink px-7 py-9 text-cream sm:px-12 sm:py-12 lg:grid-cols-[0.7fr_1.3fr]">
      <DisplayHeading className="text-cream">Stated plainly.</DisplayHeading>
      <div>
        <ul className="divide-y divide-white/15">
          {items.map((t) => (
            <li key={t.key} className="py-4 text-[17px] leading-relaxed text-cream/90 first:pt-1">
              {t.says}
            </li>
          ))}
        </ul>
        <Link
          to={link.to}
          className="mt-2 inline-flex min-h-11 items-center rounded-md text-[17px] text-cream/90 underline decoration-cream/40 underline-offset-4 transition-colors duration-150 hover:decoration-cream focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#a884ff]"
        >
          {link.label}
        </Link>
      </div>
    </div>
  )
}
