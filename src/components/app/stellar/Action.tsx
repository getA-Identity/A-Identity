/**
 * The owner's actions, as one list: what an action does on the left, its control on the right, a
 * hairline between two of them. Both vault screens draw theirs with this, one at a time and in words.
 */
import type { ReactNode } from 'react'

export function ActionList({ children }: { children: ReactNode }) {
  return <div className="divide-y divide-foreground/10 border-t border-foreground/10">{children}</div>
}

export function Action({ title, about, children }: { title: string; about: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="grid gap-x-10 gap-y-4 py-7 last:pb-0 xl:grid-cols-[280px_minmax(0,1fr)]">
      <div>
        <h4 className="text-[19px] font-semibold tracking-[-0.018em]">{title}</h4>
        <p className="mt-1.5 max-w-[60ch] text-[15px] leading-relaxed text-foreground/75">{about}</p>
      </div>
      <div className="min-w-0 space-y-4">{children}</div>
    </section>
  )
}

