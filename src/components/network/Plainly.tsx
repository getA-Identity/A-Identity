import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { nth, Split } from '../site/Band'
import { Button } from '../ui/button'

/**
 * "Stated plainly": the limits of a network page, in the open. Both network pages end with it,
 * so a reader who scrolls to the end leaves with what is ours, what is not and what still runs
 * on a testnet. Whatever is longer than a sentence goes under the list, as lines that open.
 */
export default function Plainly({ items, link, children }: { items: readonly { key: string; says: ReactNode }[]; link: { to: string; label: string }; children?: ReactNode }) {
  return (
    <Split
      // The bar has a second floor on both pages, so the words that stay in view stay under it.
      title="Stated plainly."
      aside={
        <Button asChild variant="secondary">
          <Link to={link.to}>
            {link.label} <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </Button>
      }
    >
      <ul>
        {items.map((t, i) => (
          <li key={t.key} style={nth(i)} className="rise border-t border-border py-5 text-body text-foreground/85">
            {t.says}
          </li>
        ))}
      </ul>
      {children}
    </Split>
  )
}
