import { type ReactNode } from 'react'
import { Check, Minus } from 'lucide-react'
import { nth } from '../site/Band'

/**
 * What this page can check and what it cannot, side by side. Somebody who holds a bank account
 * number or a card shop in their hands should see at once that it is not for this field.
 */
export default function Reach({ can, cannot, more }: { can: readonly ReactNode[]; cannot: readonly ReactNode[]; /** Something to press under the first list. */ more?: ReactNode }) {
  return (
    <div className="mb-10 grid last:mb-0 gap-[var(--gap)] md:grid-cols-2">
      {(
        [
          ['You can check', can, Check, 'text-accent'],
          ['Not here, today', cannot, Minus, 'text-foreground/75'],
        ] as const
      ).map(([title, items, Icon, cls], i) => (
        <div key={title} className="rise flex flex-col rounded-panel bg-card p-6 text-card-foreground sm:p-8" style={nth(i)}>
          <h3 className="text-sub font-semibold">{title}</h3>
          <ul className="mt-4 space-y-3 text-body text-foreground/85">
            {items.map((x, k) => (
              <li key={k} className="flex gap-3">
                <Icon size={18} strokeWidth={2.4} aria-hidden="true" className={`mt-1 shrink-0 ${cls}`} />
                <span className="min-w-0">{x}</span>
              </li>
            ))}
          </ul>
          {i === 0 && more && <div className="mt-auto flex flex-wrap gap-2 pt-6">{more}</div>}
        </div>
      ))}
    </div>
  )
}
