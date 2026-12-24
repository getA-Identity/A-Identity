import { Fragment, type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { CHAINS } from '../../lib/chains'
import { nth } from '../site/Band'
import { LANDSCAPE, ourRow, SOURCES, SOURCES_READ, type LandscapeGroup } from './content'

const COLUMNS = ['Approach', 'Who runs it', 'Identity model', 'Where limits live', 'Open or permissioned', 'Status, dated'] as const

const sourceId = (n: number) => `manifesto-source-${n}`

/** Footnote marks after a cell, each one a jump to the numbered source. */
function Refs({ refs }: { refs: readonly number[] }) {
  if (refs.length === 0) return null
  return (
    <span className="ml-1.5 whitespace-nowrap">
      [
      {refs.map((n, i) => (
        <Fragment key={n}>
          {i > 0 && ', '}
          <a href={`#${sourceId(n)}`} aria-label={`Source ${n}`} className="rounded font-medium text-accent underline underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
            {n}
          </a>
        </Fragment>
      ))}
      ]
    </span>
  )
}

const cell = 'border-t border-border px-4 py-4 align-top text-small'
const Cell = ({ children }: { children: ReactNode }) => <td className={cn(cell, 'text-foreground/80')}>{children}</td>

/**
 * A real table that scrolls inside its own frame where it does not fit. The first column stays
 * in place, so a reader who is far to the right still knows whose row it is.
 */
function Table({ groups }: { groups: readonly Pick<LandscapeGroup, 'label' | 'rows'>[] }) {
  return (
    <div role="region" aria-label="The full landscape table" tabIndex={0} className="overflow-x-auto rounded-panel bg-card focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
      <table className="w-full min-w-[1100px] table-fixed border-separate border-spacing-0">
        <colgroup>
          <col className="w-[164px]" />
          <col className="w-[15.5%]" />
          <col className="w-[20.5%]" />
          <col className="w-[15%]" />
          <col className="w-[14.5%]" />
          <col />
        </colgroup>
        <thead>
          <tr>
            {COLUMNS.map((c, i) => (
              <th key={c} scope="col" className={cn('px-4 py-4 text-left text-small font-medium text-foreground/75', i === 0 && 'sticky left-0 z-[1] bg-card')}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <Fragment key={g.label}>
              <tr>
                <th colSpan={COLUMNS.length} scope="colgroup" className="border-t border-border bg-foreground/[0.05] px-4 py-3 text-left text-body font-semibold">
                  <span className="sticky left-4">{g.label}</span>
                </th>
              </tr>
              {g.rows.map((r) => (
                <tr key={r.name}>
                  <th scope="row" className={cn(cell, 'sticky left-0 z-[1] bg-card text-left font-semibold')}>
                    {r.name}
                  </th>
                  <Cell>{r.who}</Cell>
                  <Cell>{r.identity}</Cell>
                  <Cell>{r.limits}</Cell>
                  <Cell>{r.access}</Cell>
                  <Cell>
                    {r.status}
                    <Refs refs={r.refs} />
                  </Cell>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Sources() {
  return (
    <div>
      <h3 className="text-title font-semibold text-foreground">Sources</h3>
      <p className="mt-2 max-w-[62ch]">Each row cites what we read, by number. Every page below was read on {SOURCES_READ}; the date after a title is the date the source itself carries.</p>
      <ol className="mt-5 grid gap-x-12 gap-y-3 text-small md:grid-cols-2">
        {SOURCES.map((s, i) => (
          <li key={s.href} id={sourceId(i + 1)} className="flex gap-3 rounded target:bg-accent/10">
            <span className="w-6 shrink-0 text-right tabular-nums text-foreground/75">{i + 1}</span>
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {s.org},{' '}
              <a href={s.href} target="_blank" rel="noopener noreferrer" className="text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-current">
                {s.title}
              </a>
              {s.date ? `, ${s.date}` : ''}.
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

/**
 * Who else works on the question, in one look: what each group works on and who is in it. The
 * table with what each approach does about identity and limits is LandscapeTable, which stands
 * behind the page's fold for developers.
 */
export function Landscape() {
  return (
    <>
      <dl>
        {LANDSCAPE.map((g, n) => (
          <div key={g.label} className="grid-12 relative !gap-y-4 py-7 lg:py-8">
            <span aria-hidden="true" className="draw-line absolute inset-x-0 top-0 h-px bg-border" style={nth(n)} />
            <dt className="lg:col-span-4">
              <span className="block text-title font-semibold">{g.plain.label}</span>
              <span className="mt-2 block max-w-[34ch] text-body text-foreground/75">{g.plain.what}</span>
            </dt>
            <dd className="lg:col-span-8">
              <ul className="flex flex-wrap gap-3">
                {g.rows.map((r, i) => (
                  <li key={r.name} className="rise rounded-card bg-card px-5 py-3 text-body font-medium" style={nth(i)}>
                    {r.short}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ))}
      </dl>
      <div className="grid-12 relative pt-8">
        <span aria-hidden="true" className="absolute inset-x-0 top-0 h-px bg-border" />
        <p className="text-lead lg:col-span-8 lg:col-start-5">
          What we add is the question before the payment: who gets the money? We build on the open standards in this list and do not replace them.
        </p>
      </div>
    </>
  )
}

/** Every approach with a dated source, our own row last in the same terms. The counts in that row
 *  come from the generated registry mirror, so they move when the registry does. */
export function LandscapeTable() {
  const counts = {
    live: CHAINS.filter((c) => c.status === 'live').length,
    beta: CHAINS.filter((c) => c.status === 'beta').length,
  }
  const groups: readonly Pick<LandscapeGroup, 'label' | 'rows'>[] = [...LANDSCAPE, { label: 'This project', rows: [ourRow(counts)] }]
  return (
    <div className="grid gap-12">
      <Table groups={groups} />
      <Sources />
    </div>
  )
}
