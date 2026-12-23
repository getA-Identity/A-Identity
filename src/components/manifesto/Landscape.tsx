import { Fragment, type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { CHAINS } from '../../lib/chains'
import { Fold, Folds } from '../site/Fold'
import { LANDSCAPE, ourRow, REVISED, SOURCES, type LandscapeGroup } from './content'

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
          <a href={`#${sourceId(n)}`} aria-label={`Source ${n}`} className="rounded font-medium text-accent underline underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring dark:text-[#b79cff]">
            {n}
          </a>
        </Fragment>
      ))}
      ]
    </span>
  )
}

const cell = 'border-t border-foreground/15 px-4 py-4 align-top text-[15px] leading-[1.5]'
const Cell = ({ children }: { children: ReactNode }) => <td className={cn(cell, 'text-foreground/80')}>{children}</td>

/**
 * A real table that scrolls inside its own frame where it does not fit. The first column stays
 * in place, so a reader who is far to the right still knows whose row it is.
 */
function Table({ groups }: { groups: readonly LandscapeGroup[] }) {
  return (
    <div role="region" aria-label="The full landscape table" tabIndex={0} className="overflow-x-auto rounded-[24px] bg-card focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
      <table className="w-full min-w-[1160px] table-fixed border-separate border-spacing-0">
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
              <th key={c} scope="col" className={cn('px-4 py-4 text-left text-[15px] font-medium text-foreground/70', i === 0 && 'sticky left-0 z-[1] bg-card')}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <Fragment key={g.label}>
              <tr>
                <th colSpan={COLUMNS.length} scope="colgroup" className="border-t border-foreground/15 bg-foreground/[0.05] px-4 py-3 text-left text-[17px] font-semibold tracking-[-0.012em]">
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
    <div className="mt-12">
      <h3 className="text-[clamp(1.25rem,1.14rem+0.5vw,1.625rem)] font-semibold tracking-[-0.018em] text-foreground">Sources</h3>
      <p className="mt-2 max-w-[62ch]">Each row cites what we read, by number. Every page below was read on {REVISED}; the date after a title is the date the source itself carries.</p>
      <ol className="mt-5 grid gap-x-12 gap-y-3 text-[15px] leading-relaxed md:grid-cols-2">
        {SOURCES.map((s, i) => (
          <li key={s.href} id={sourceId(i + 1)} className="flex gap-3 rounded target:bg-accent/10">
            <span className="w-6 shrink-0 text-right tabular-nums text-foreground/70">{i + 1}</span>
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
 * The landscape as of REVISED. First who is in it, in one look; then, behind a line that opens,
 * the table with what each approach does about identity and limits, every status against a dated
 * source, and our own row last in the same terms. The chain counts in that row come from the
 * generated registry mirror, so they move when the registry does.
 */
export function Landscape() {
  const counts = {
    live: CHAINS.filter((c) => c.status === 'live').length,
    beta: CHAINS.filter((c) => c.status === 'beta').length,
  }
  const groups: readonly LandscapeGroup[] = [...LANDSCAPE, { label: 'This project', rows: [ourRow(counts)] }]
  const rows = LANDSCAPE.reduce((n, g) => n + g.rows.length, 0)
  return (
    <>
      <dl className="border-t border-foreground/15">
        {LANDSCAPE.map((g) => (
          <div key={g.label} className="grid gap-x-10 gap-y-1.5 border-b border-foreground/15 py-5 lg:grid-cols-[280px_minmax(0,1fr)]">
            <dt className="text-[17px] text-foreground/75">{g.label}</dt>
            <dd className="text-[clamp(1.125rem,1.05rem+0.4vw,1.375rem)] font-medium leading-[1.4] tracking-[-0.012em]">
              {g.rows.map((r, i) => (
                <Fragment key={r.name}>
                  {i > 0 && <span className="text-foreground/70">; </span>}
                  {r.name}
                </Fragment>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      <Folds className="mt-10 border-t-0">
        <Fold title="Read the full table" aside={`${rows} approaches, ${SOURCES.length} sources`} className="[&>div]:max-w-none [&>div]:pr-0">
          <Table groups={groups} />
          <Sources />
        </Fold>
      </Folds>
    </>
  )
}
