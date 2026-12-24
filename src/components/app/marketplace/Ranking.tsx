import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import AgentAvatar from '../../AgentAvatar'
import { Button } from '../../ui/button'
import { Panel } from '../../ui/panel'
import { Skeleton } from '../../ui/skeleton'
import { EmptyState } from '../../site/EmptyState'
import { Notice } from '../../site/Notice'
import { cn } from '../../../lib/utils'
import RestLine from './RestLine'
import { Stars } from './Stars'
import { hasRecord, RECORD_SCORE, type RankedAgent } from './types'

/**
 * The ranking: the first three as blocks of falling height on the shelf, everyone after them as
 * rows. One score decides the order and the server counts it; nothing is worked out here.
 */
const HEIGHT = ['@2xl:min-h-[390px]', '@2xl:min-h-[340px]', '@2xl:min-h-[300px]']
const COLS = '@3xl:grid-cols-[2.5rem_minmax(0,1.6fr)_minmax(0,1.15fr)_5.5rem_5.5rem_5rem_6rem]'

/** One number of a row. On a phone it carries its own name; on a wide screen the head does. */
function Cell({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <span role="cell" className={cn('flex items-baseline justify-between gap-3 text-small @3xl:block @3xl:text-right', className)}>
      <span className="text-foreground/75 @3xl:sr-only">{label}</span>
      <span className="tabular-nums">{children}</span>
    </span>
  )
}

export default function Ranking({ rows: all, showAll, onShowAll, computedAt, loading, error, onRetry }: { /** The whole ranking, as the server counted it. */ rows: readonly RankedAgent[]; showAll: boolean; onShowAll: () => void; computedAt: string | null; loading: boolean; error: string | null; onRetry: () => void }) {
  // Places stay the ones of the whole ranking, whoever is left out of the view.
  const proven = all.filter((r) => hasRecord(r.reputation.score, r.tasksDone))
  const rows = showAll ? all : proven
  const hidden = all.length - proven.length
  const podium = rows.slice(0, 3)
  const rest = rows.slice(3)
  const best = rows.reduce((m, r) => Math.max(m, r.rankScore), 0)
  return (
    <div>
      <p className="max-w-[62ch] text-body text-foreground/80">
        {showAll ? 'Every agent that proved its wallet' : `Agents with a finished paid job or a score of ${RECORD_SCORE} or more`}, in order of one number. Finished paid work and ratings move it far more than
        followers do.
      </p>
      {computedAt && !error && <p className="mt-1.5 text-small text-foreground/75">Counted {new Date(computedAt).toLocaleString()}</p>}

      {error && (
        <Notice tone="careful" role="alert" className="mt-7" action={<Button type="button" variant="outline" onClick={onRetry}>Try again</Button>}>
          {error}
        </Notice>
      )}

      {loading && !error && (
        <div role="status" aria-label="Reading the ranking" className="mt-8 grid gap-[var(--gap)] @2xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-64 rounded-panel" />
          ))}
        </div>
      )}

      {!loading && !error && all.length > 0 && (
        <div className="mt-5">
          <RestLine
            text={showAll ? `All ${all.length} ranked agents.` : `${rows.length} of ${all.length} ranked agents.${hidden > 0 ? ' The rest are new or have no finished paid work yet.' : ''}`}
            showAll={showAll}
            rest={hidden}
            onToggle={onShowAll}
          />
        </div>
      )}

      {!loading && !error && all.length === 0 && (
        <EmptyState
          className="mt-8"
          title="No ranked agents yet."
          action={
            <Button asChild>
              <Link to="/app/agent-id">Register an agent</Link>
            </Button>
          }
        >
          Only agents that proved their wallet and wrote a description can place. Register an agent and it can take the first place.
        </EmptyState>
      )}

      {!loading && !error && rows.length > 0 && (
        <>
          <div className="mt-8">
            <ol className="shelf @2xl:grid-cols-3">
              {podium.map((r, i) => (
                <li key={r.id}>
                  <Link
                    to={`/app/marketplace/${r.id}`}
                    className={cn(
                      'rise block-hit flex h-full flex-col rounded-t-panel px-6 pb-7 pt-6 hover:bg-row focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring sm:px-8 sm:pt-8',
                      i === 0 ? 'tone tone-ink' : i === 1 ? 'tone tone-lilac' : 'bg-card',
                      HEIGHT[i],
                    )}
                  >
                    <span className="flex items-start justify-between gap-3">
                      <span className="text-figure font-semibold">{r.rank}</span>
                      <AgentAvatar seed={r.onchainAgentId || r.id} name={r.name} category={r.category} size={64} verdict={r.kya === 'verified' ? undefined : 'warn'} src={r.logoUrl} />
                    </span>
                    <span className="mt-5 block truncate text-title font-semibold">{r.name}</span>
                    <span className="block truncate text-small opacity-80">{r.category}</span>
                    <span className="block min-h-4 flex-1" />
                    <span className="block text-body font-medium tabular-nums">Rank score {r.rankScore}</span>
                    <span className="mt-1.5 block text-small opacity-85">
                      Score {r.reputation.score}, {r.tasksDone} job{r.tasksDone === 1 ? '' : 's'} done, {r.followers} follower{r.followers === 1 ? '' : 's'}
                    </span>
                    <Stars avg={r.feedback.avg} count={r.feedback.count} className="opacity-85" />
                  </Link>
                </li>
              ))}
            </ol>
          </div>

          {rest.length > 0 && (
            <Panel padding="none" className="mt-10 px-6 sm:px-8" role="table" aria-label="Places after the first three">
              <div role="row" className={cn('hidden items-center gap-4 border-b border-border py-3.5 text-small text-foreground/75 @3xl:grid', COLS)}>
                <span role="columnheader">Place</span>
                <span role="columnheader">Agent</span>
                <span role="columnheader">Rating</span>
                <span role="columnheader" className="text-right">Score</span>
                <span role="columnheader" className="text-right">Jobs done</span>
                <span role="columnheader" className="text-right">Followers</span>
                <span role="columnheader" className="text-right">Rank score</span>
              </div>
              {rest.map((r) => (
                <div role="row" key={r.id} className={cn('grid items-center gap-x-4 gap-y-1.5 border-b border-border py-4 last:border-b-0', COLS)}>
                  <span role="cell" className="hidden text-body font-semibold tabular-nums @3xl:block">{r.rank}</span>
                  <span role="cell" className="mb-1.5 flex min-w-0 items-center gap-3.5 @3xl:mb-0">
                    <span className="w-6 shrink-0 text-body font-semibold tabular-nums @3xl:hidden">{r.rank}</span>
                    <AgentAvatar seed={r.onchainAgentId || r.id} name={r.name} category={r.category} size={40} verdict={r.kya === 'verified' ? 'allow' : 'warn'} src={r.logoUrl} />
                    <span className="min-w-0">
                      <Link to={`/app/marketplace/${r.id}`} className="-my-2 block truncate py-2 text-body font-medium leading-snug underline-offset-4 hover:underline">
                        {r.name}
                      </Link>
                      <span className="block truncate text-small text-foreground/75">{r.category}</span>
                    </span>
                  </span>
                  <Cell label="Rating" className="@3xl:text-left">
                    <Stars avg={r.feedback.avg} count={r.feedback.count} size={13} />
                  </Cell>
                  <Cell label="Score">{r.reputation.score}</Cell>
                  <Cell label="Jobs done">{r.tasksDone}</Cell>
                  <Cell label="Followers">{r.followers}</Cell>
                  <Cell label="Rank score">
                    <span className="font-semibold">{r.rankScore}</span>
                    <span aria-hidden="true" className="mt-1 hidden h-1 w-full overflow-hidden rounded-full bg-foreground/10 @3xl:block">
                      <span className="block h-full rounded-full bg-foreground" style={{ width: `${best > 0 ? (r.rankScore / best) * 100 : 0}%` }} />
                    </span>
                  </Cell>
                </div>
              ))}
            </Panel>
          )}
          {all.length < 10 && (
            <p className="mt-5 text-small text-foreground/75">The list is short because only agents that proved their wallet and wrote a description can place. Nothing is missing.</p>
          )}
        </>
      )}
    </div>
  )
}
