import type { ReactNode } from 'react'
import { Band, Split, type Tone } from '../site/Band'
import type { Part } from '../../lib/legal/pages'

/**
 * One part of a legal page, as one floor: its heading and the sentence that introduces it on
 * the left, its rows on the right. The floor carries the part's id, so a link to it
 * (/terms#risk, /privacy#kvkk) and the row of stops both land on it.
 *
 * A part with one row does not say its name twice: the row's label is kept for a screen
 * reader and the sentence is set a size larger.
 */
export default function LegalPart({ part, tone, children }: { part: Part; tone: Tone; children?: ReactNode }) {
  const list = part.rows.length > 1
  return (
    <Band id={part.id} tone={tone}>
      <Split title={part.title} lede={part.intro}>
        <dl className={list ? 'border-t border-border' : undefined}>
          {part.rows.map((row) => (
            <div key={row.label} className={list ? 'rise border-b border-border py-8' : undefined}>
              <dt className={list ? 'text-sub font-medium' : 'sr-only'}>{row.label}</dt>
              <dd className={list ? 'mt-3 max-w-[68ch] text-body text-foreground/80' : 'rise max-w-[60ch] text-lead text-foreground/85'}>{row.text}</dd>
            </div>
          ))}
        </dl>
        {children}
      </Split>
    </Band>
  )
}
