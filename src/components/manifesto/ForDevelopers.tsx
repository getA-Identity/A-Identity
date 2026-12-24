import type { ReactNode } from 'react'
import { DOCS_URL } from '../../lib/brand'
import { Fold, Folds } from '../site/Fold'
import { LANDSCAPE, MECHANISMS, PRINCIPLES, REFUSALS, SOURCES } from './content'
import { LandscapeTable } from './Landscape'

const APPROACHES = LANDSCAPE.reduce((n, g) => n + g.rows.length, 0)

function Rows({ rows }: { rows: readonly { name: string; text: ReactNode }[] }) {
  return (
    <dl className="mt-4">
      {rows.map((r) => (
        <div key={r.name} className="grid-12 !gap-y-1 border-t border-border py-4">
          <dt className="font-medium text-foreground lg:col-span-4">{r.name}</dt>
          <dd className="lg:col-span-8">{r.text}</dd>
        </div>
      ))}
    </dl>
  )
}

/** The exact wording of everything above, in one place: which standard and which part of the product
 *  stands behind each law, each refusal and each word, and the table of who else is building. */
export function ForDevelopers() {
  return (
    <Folds className="mt-[var(--head)]">
      <Fold title="For developers" aside={<span className="hidden sm:inline">{`${APPROACHES} approaches, ${SOURCES.length} sources`}</span>} className="[&>div]:max-w-none [&>div]:pr-0">
        <div data-dev className="grid gap-14 pt-4">
          <div>
            <h3 className="text-title font-semibold text-foreground">What keeps each law</h3>
            <Rows rows={PRINCIPLES.map((p) => ({ name: p.law, text: p.exact }))} />
          </div>
          <div id="mechanisms" className="scroll-mt-32">
            <h3 className="text-title font-semibold text-foreground">Five parts of the product</h3>
            <Rows
              rows={MECHANISMS.map((m) => ({
                name: `${m.principle}: ${m.mechanism}`,
                text: (
                  <>
                    <span className="font-medium text-foreground">{m.gloss}.</span> {m.standard}
                  </>
                ),
              }))}
            />
          </div>
          <div>
            <h3 className="text-title font-semibold text-foreground">What the code refuses</h3>
            <Rows rows={REFUSALS.map((r) => ({ name: r.title, text: r.exact }))} />
          </div>
          <div>
            <h3 className="text-title font-semibold text-foreground">Who else is building, in full</h3>
            <p className="mb-5 mt-2 max-w-[62ch]">A map, not a scoreboard: every row states what we could verify.</p>
            <LandscapeTable />
          </div>
          <p>
            The long version is in{' '}
            <a href={DOCS_URL} target="_blank" rel="noopener noreferrer" className="rounded-sm font-medium text-accent underline underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
              the docs
            </a>
            .
          </p>
        </div>
      </Fold>
    </Folds>
  )
}
