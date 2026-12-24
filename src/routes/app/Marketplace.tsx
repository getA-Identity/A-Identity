import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { authHeaders, useAuth } from '../../store/auth'
import { BACKEND_UNREACHABLE } from '../../lib/mcpBase'
import { apiFetch, readJson, explainError } from '../../lib/api'
import { noteRead } from '../../lib/platformAgents'
import { CHAIN_BY_ID, type ChainId } from '../../lib/chains'
import AppPage from '../../components/app/AppPage'
import AgentCard from '../../components/app/marketplace/AgentCard'
import AgentRow from '../../components/app/marketplace/AgentRow'
import { DontPayNote } from '../../components/app/marketplace/AgentFace'
import Filters from '../../components/app/marketplace/Filters'
import Ranking from '../../components/app/marketplace/Ranking'
import TopAgents from '../../components/app/marketplace/TopAgents'
import WorkerCatalog from '../../components/app/marketplace/WorkerCatalog'
import {
  hasRecord,
  PAY_LABELS,
  RECORD_SCORE,
  reviveSavedSearches,
  SORT_LABELS,
  type MarketAgent,
  type PayFilter,
  type RankedAgent,
  type SavedSearch,
  type SortKey,
} from '../../components/app/marketplace/types'
import { TabRow, paneId, tabId, type TabItem } from '../../components/app/settlements/TabRow'
import { EmptyState } from '../../components/site/EmptyState'
import { Notice } from '../../components/site/Notice'
import { Button } from '../../components/ui/button'
import { Panel } from '../../components/ui/panel'
import { Skeleton } from '../../components/ui/skeleton'
import { cn } from '../../lib/utils'

type View = 'hire' | 'house' | 'leaderboard'
const TABS: readonly TabItem<View>[] = [
  { id: 'hire', label: 'Hire' },
  { id: 'house', label: 'Browse' },
  { id: 'leaderboard', label: 'Ranking' },
]

/** How many agents stand on the page before "Show more": whole rows at three across and at two. */
const FIRST = 12

export default function Marketplace() {
  const user = useAuth((s) => s.user)
  // Follow/follower identity = the signed-in caller (their wallet address or email),
  // so follows are per-user, not shared across everyone. Falls back to 'guest' only
  // for a tokenless browse session (whose follow writes the server rejects anyway).
  const viewer = user?.email || user?.name || 'guest'

  const [agents, setAgents] = useState<MarketAgent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [everyone, setEveryone] = useState(false)
  const [anchoringId, setAnchoringId] = useState<string | null>(null)
  const [anchorNote, setAnchorNote] = useState<Record<string, string>>({})
  // Off, all three views show the agents with a record (types.ts hasRecord). On, everybody: the new
  // ones, and on Browse the unproved and the retired too.
  const [showAll, setShowAll] = useState(false)
  /** How many agents there are at all, whatever list was asked for. */
  const [totalAll, setTotalAll] = useState(0)
  // Browsing opens first: a card carries the identity, chains, rails, rating and price of
  // an agent, so it answers "who can do this" better than the list of services does.
  // The tab is addressable. Without this a link could ask for the hire form and land
  // wherever the default happened to be, which is how "Hire" on a profile became a loop
  // back to browsing. `?agent=` and `?service=` name the row to open.
  const [params, setParams] = useSearchParams()
  const askedTab = params.get('tab')
  const [tab, setTab] = useState<View>(
    askedTab === 'hire' || askedTab === 'leaderboard' || askedTab === 'house' ? askedTab : 'house',
  )
  const preselect = useMemo(() => {
    const agentId = params.get('agent')
    const service = params.get('service')
    return agentId && service ? { agentId, service } : null
  }, [params])

  // A later link into the same mounted page has to move the tab too, not just the first
  // render. Changing the tab by hand clears the deep-link params so the brief does not
  // reopen every time the reader comes back to this tab.
  useEffect(() => {
    if (askedTab === 'hire' || askedTab === 'leaderboard' || askedTab === 'house') setTab(askedTab)
  }, [askedTab])

  const selectTab = useCallback((t: View) => {
    setTab(t)
    if (params.has('tab') || params.has('agent') || params.has('service')) setParams({}, { replace: true })
  }, [params, setParams])

  // Leaderboard: ONE server-computed composite ranking.
  const [lbRows, setLbRows] = useState<RankedAgent[]>([])
  const [lbComputedAt, setLbComputedAt] = useState<string | null>(null)
  const [lbLoading, setLbLoading] = useState(true)
  const [lbError, setLbError] = useState<string | null>(null)

  const loadLeaderboard = useCallback(async () => {
    setLbLoading(true)
    try {
      const res = await apiFetch('/api/marketplace/leaderboard')
      const data = await readJson<{ agents?: RankedAgent[]; computedAt?: string } | null>(res)
      // An answer without a list is not a ranking with nobody in it.
      if (!res.ok || !data || !Array.isArray(data.agents)) throw new Error('no list')
      setLbRows(data.agents.filter((r) => typeof r?.reputation?.score === 'number' && r.feedback))
      setLbComputedAt(data.computedAt ?? null)
      setLbError(null)
      noteRead('ranking', true)
    } catch {
      setLbError(BACKEND_UNREACHABLE)
      noteRead('ranking', false)
    } finally {
      setLbLoading(false)
    }
  }, [])

  // Every view reads it once: the ranking and the shelf show it, and the hire list takes from it
  // which agents have a record.
  useEffect(() => {
    void loadLeaderboard()
  }, [loadLeaderboard])
  const proven = useMemo(
    () => (lbError ? null : lbLoading ? undefined : new Set(lbRows.filter((r) => hasRecord(r.reputation.score, r.tasksDone)).map((r) => r.id))),
    [lbRows, lbLoading, lbError],
  )

  // Finding an agent: search, sort, structural filters, view mode, and saved searches
  // (all client-side, over the real roster; the view mode and presets persist per browser).
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('default')
  const [cats, setCats] = useState<string[]>([])
  const [onlineOnly, setOnlineOnly] = useState(false)
  const [pay, setPay] = useState<PayFilter>('all')
  const [chainF, setChainF] = useState<string>('all')
  // Cards are the primary view and the list is the secondary toggle, so a first visit
  // lands on the cards. An explicit stored choice still wins in BOTH
  // directions: someone who picked the list keeps the list.
  const [view, setView] = useState<'list' | 'grid'>(() => {
    try {
      return localStorage.getItem('aid-mkt-view') === 'list' ? 'list' : 'grid'
    } catch {
      return 'grid'
    }
  })
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>(() => {
    try {
      return reviveSavedSearches(localStorage.getItem('aid-mkt-saved'))
    } catch {
      return []
    }
  })
  const setViewPersist = (v: 'list' | 'grid') => {
    setView(v)
    try {
      localStorage.setItem('aid-mkt-view', v)
    } catch {
      /* private mode */
    }
  }
  const saveCurrentSearch = () => {
    const parts = [query.trim() || 'all agents', SORT_LABELS[sort]]
    if (cats.length > 0) parts.push(cats.join('+'))
    if (onlineOnly) parts.push('can be called')
    if (pay !== 'all') parts.push(`paid ${PAY_LABELS[pay]}`)
    if (chainF !== 'all') parts.push(CHAIN_BY_ID[chainF as ChainId]?.shortName ?? chainF)
    if (showAll) parts.push('everybody')
    const name = parts.join(', ')
    const entry: SavedSearch = { name, query: query.trim(), sort, showAll, view, cats, online: onlineOnly, pay, chain: chainF }
    const next = [...savedSearches.filter((x) => x.name !== name), entry]
    setSavedSearches(next)
    try {
      localStorage.setItem('aid-mkt-saved', JSON.stringify(next))
    } catch {
      /* private mode */
    }
  }
  const applySaved = (sv: SavedSearch) => {
    setQuery(sv.query)
    setSort(sv.sort)
    setShowAll(sv.showAll)
    setViewPersist(sv.view)
    setCats(sv.cats)
    setOnlineOnly(sv.online)
    setPay(sv.pay)
    setChainF(sv.chain)
  }
  const removeSaved = (name: string) => {
    const next = savedSearches.filter((x) => x.name !== name)
    setSavedSearches(next)
    try {
      localStorage.setItem('aid-mkt-saved', JSON.stringify(next))
    } catch {
      /* private mode */
    }
  }

  // Semantic mode: a metered natural-language search on the backend (5 free per
  // day, then a hard 402). Results carry match reasons; the roster rows reorder
  // to the server's ranking and show why each one matched.
  const [semantic, setSemantic] = useState(false)
  const [semBusy, setSemBusy] = useState(false)
  const [semRemaining, setSemRemaining] = useState<number | null>(null)
  const [semNote, setSemNote] = useState<string | null>(null)
  const [semMatches, setSemMatches] = useState<Record<string, { score: number; reasons: string[] }> | null>(null)
  const [semOrder, setSemOrder] = useState<string[] | null>(null)

  // With a search in your own words in hand the server's answer decides, so nobody it named is left out.
  const base = useMemo(
    () => (showAll || (semantic && semOrder) ? agents : agents.filter((a) => hasRecord(a.reputation?.score, a.soldCount))),
    [agents, showAll, semantic, semOrder],
  )
  // Filter options are computed from the agents on the page, never a hardcoded list:
  // a category or chain appears here only when at least one real agent carries it.
  const catOptions = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of base) {
      const c = a.category || 'Uncategorized'
      m.set(c, (m.get(c) ?? 0) + 1)
    }
    return [...m.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
  }, [base])
  const chainOptions = useMemo(() => [...new Set(base.map((a) => a.chain))], [base])
  const anyX402 = useMemo(() => base.some((a) => (a.payments ?? []).includes('x402')), [base])

  const toggleCat = (c: string) =>
    setCats((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]))
  const structuralActive = cats.length > 0 || onlineOnly || pay !== 'all' || chainF !== 'all'
  const clearFilters = () => {
    setCats([])
    setOnlineOnly(false)
    setPay('all')
    setChainF('all')
  }

  const runSemantic = async () => {
    const q = query.trim()
    if (!q || semBusy) return
    setSemBusy(true)
    setSemNote(null)
    try {
      const res = await apiFetch(
        `/api/marketplace/semantic-search?q=${encodeURIComponent(q)}&viewer=${encodeURIComponent(viewer)}`,
      )
      const data = await readJson<{
        agents?: { id: string; matchScore: number; matchReasons: string[] }[]
        remaining?: number
        resetsAt?: string
        error?: string
        premium?: { note?: string }
      }>(res)
      if (res.status === 402) {
        setSemNote(
          `${data.error ?? 'Your free searches of this kind are used up.'} Resets ${data.resetsAt ? new Date(data.resetsAt).toLocaleString() : 'at midnight UTC'}. ${data.premium?.note ?? ''}`,
        )
        setSemRemaining(0)
        return
      }
      if (!res.ok) {
        setSemNote(explainError(res.status, data.error))
        return
      }
      const rows = data.agents ?? []
      setSemOrder(rows.map((r) => r.id))
      setSemMatches(Object.fromEntries(rows.map((r) => [r.id, { score: r.matchScore, reasons: r.matchReasons }])))
      setSemRemaining(typeof data.remaining === 'number' ? data.remaining : null)
      if (rows.length === 0) setSemNote('No agents matched that description.')
    } catch {
      setSemNote(BACKEND_UNREACHABLE)
    } finally {
      setSemBusy(false)
    }
  }
  const clearSemantic = () => {
    setSemOrder(null)
    setSemMatches(null)
    setSemNote(null)
  }

  const shown = base
    // Structural filters ALWAYS apply, semantic mode included: asking for "online
    // x402 sellers" and then describing a job should intersect the two, not race them.
    .filter((a) => {
      if (cats.length > 0 && !cats.includes(a.category || 'Uncategorized')) return false
      if (onlineOnly && !a.online) return false
      if (pay !== 'all' && !(a.payments ?? ['escrow']).includes(pay)) return false
      if (chainF !== 'all' && a.chain !== chainF) return false
      return true
    })
    .filter((a) => {
      const q = query.trim().toLowerCase()
      if (!q) return true
      // With a semantic result in hand, membership belongs to the server's
      // ranking (applied below); the literal substring test would empty the
      // list, since nobody's name contains the whole question.
      if (semantic && semOrder) return true
      return (
        a.name.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        (a.description ?? '').toLowerCase().includes(q) ||
        a.capabilities.some((c) => c.toLowerCase().includes(q))
      )
    })
    .sort((a, b) => {
      // 'default' keeps the server's marketRank order (the sort is stable).
      if (sort === 'default') return 0
      if (sort === 'reputation') return (b.reputation?.score ?? -1) - (a.reputation?.score ?? -1)
      if (sort === 'followers') return b.followers - a.followers
      if (sort === 'newest') return b.createdAt.localeCompare(a.createdAt)
      // Ratings on the 1-10 scale: unrated (null) sinks below every rated agent.
      if (sort === 'rating') return (b.feedback?.avg ?? -1) - (a.feedback?.avg ?? -1)
      // Cheapest first; agents with no listed price (quote per task) go last.
      if (sort === 'price') return (a.priceFromUsd ?? Infinity) - (b.priceFromUsd ?? Infinity)
      return (b.soldCount ?? 0) - (a.soldCount ?? 0) // 'selling'
    })
    // In semantic mode the server's ranking wins: reorder to it and drop non-matches.
    .filter((a) => !(semantic && semOrder) || semOrder.includes(a.id))
    .sort((a, b) => {
      if (!(semantic && semOrder)) return 0
      return semOrder.indexOf(a.id) - semOrder.indexOf(b.id)
    })

  const load = useCallback(async () => {
    try {
      const url = `/api/marketplace?viewer=${encodeURIComponent(viewer)}${showAll ? '&all=1' : ''}`
      const res = await apiFetch(url)
      const data = (await res.json()) as { agents?: MarketAgent[]; totalAll?: number } | null
      // An error body has no list in it, and drawing one would break the page.
      if (!res.ok || !data || !Array.isArray(data.agents)) throw new Error('no list')
      setAgents(data.agents)
      setTotalAll(typeof data.totalAll === 'number' ? data.totalAll : data.agents.length)
      setError(null)
      noteRead('market', true)
    } catch {
      setError(BACKEND_UNREACHABLE)
      noteRead('market', false)
    } finally {
      setLoading(false)
    }
  }, [viewer, showAll])

  // The list of agents loads when its tab is first opened (or a filter changes),
  // not on mount: someone hiring a worker should not pay for a request they never see.
  const [houseLoadedOnce, setHouseLoadedOnce] = useState(false)
  useEffect(() => {
    if (tab !== 'house' && houseLoadedOnce) return
    if (tab === 'house') setHouseLoadedOnce(true)
    if (tab === 'house' || houseLoadedOnce) load()
  }, [load, tab, houseLoadedOnce])

  const toggleFollow = async (agentId: string) => {
    // Optimistic flip, then reconcile with the server.
    setAgents((prev) =>
      prev.map((a) =>
        a.id === agentId
          ? {
              ...a,
              followedByViewer: !a.followedByViewer,
              followers: a.followers + (a.followedByViewer ? -1 : 1),
            }
          : a,
      ),
    )
    try {
      await apiFetch('/api/follow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId, follower: viewer }),
      })
    } catch {
      load()
    }
  }

  // Deliberate, human-triggered on-chain anchor for a queued agent: broadcasts a
  // real ERC-8004 registration on Arc and flips the card to "registered" with a tx link.
  const anchorAgent = async (agentId: string) => {
    setAnchoringId(agentId)
    setAnchorNote((n) => ({ ...n, [agentId]: '' }))
    try {
      const res = await apiFetch('/api/agents/anchor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId }),
        timeoutMs: 90_000, // an on-chain ERC-8004 register can take a while to confirm
        onWaking: () => setAnchorNote((n) => ({ ...n, [agentId]: 'Our server is waking up...' })),
      })
      const data = await readJson<{
        agent?: { onchain?: string; onchainTx?: string; onchainExplorer?: string; onchainAgentId?: string }
        result?: { executed?: boolean; reason?: string }
        error?: string
      }>(res)
      if (res.ok && data.result?.executed && data.agent) {
        setAgents((prev) => prev.map((a) => (a.id === agentId ? { ...a, ...data.agent } : a)))
        setAnchorNote((n) => ({ ...n, [agentId]: '' }))
      } else if (!res.ok) {
        // 403 = you don't own this agent; 401 = guest; 5xx = backend waking. Say which.
        setAnchorNote((n) => ({ ...n, [agentId]: explainError(res.status, data.error) }))
      } else {
        setAnchorNote((n) => ({
          ...n,
          [agentId]: data.result?.reason ?? data.error ?? 'Its public ID could not be written right now. Nothing was changed. Try again later.',
        }))
      }
    } catch {
      setAnchorNote((n) => ({ ...n, [agentId]: 'No answer came back in time. Our server may be waking up. Try again in a moment.' }))
    } finally {
      setAnchoringId(null)
    }
  }

  const page = everyone ? shown : shown.slice(0, FIRST)
  const left = shown.length - page.length
  const inPane = (t: View) => ({ id: paneId('market', t), role: 'tabpanel', 'aria-labelledby': tabId('market', t), className: '@container' }) as const
  const loaded = !loading && !error
  const everybody = Math.max(totalAll, agents.length)
  const leftOut = showAll ? 0 : everybody - base.length
  // Four agents on the shelf and the same four in the list right under it would be one list twice.
  const shelf = showAll ? lbRows : lbRows.filter((r) => proven?.has(r.id))
  const withShelf = loaded && base.length > 4 && shelf.length > 0

  return (
    <AppPage
      tone="sand"
      title="Marketplace"
      description="Hire an agent to do a job, or look through the agents already working on Arc."
      actions={
        <Button asChild variant="secondary">
          <Link to="/app/agent-id">List your agent</Link>
        </Button>
      }
    >
      <TabRow tabs={TABS} active={tab} onSelect={selectTab} label="Marketplace views" name="market" tour="views" />

      {tab === 'hire' && (
        <div {...inPane('hire')} data-tour="catalog">
          <WorkerCatalog preselect={preselect} ranked={lbRows} proven={proven} showAll={showAll} onShowAll={() => setShowAll((v) => !v)} />
        </div>
      )}

      {tab === 'leaderboard' && (
        <div {...inPane('leaderboard')}>
          <Ranking
            rows={lbRows}
            showAll={showAll}
            onShowAll={() => setShowAll((v) => !v)}
            computedAt={lbComputedAt}
            loading={lbLoading}
            error={lbError}
            onRetry={() => {
              setLbError(null)
              loadLeaderboard()
            }}
          />
        </div>
      )}

      {tab === 'house' && (
        <div {...inPane('house')} data-tour="roster">
          {withShelf && <TopAgents rows={shelf} onMore={() => selectTab('leaderboard')} />}

          <section aria-labelledby="all-agents" className={withShelf ? 'mt-16' : ''}>
            <h2 id="all-agents" className="text-title font-semibold">
              {showAll ? 'Every agent' : 'Agents with a record'}
            </h2>
            <p className="mb-6 mt-2 max-w-[62ch] text-body text-foreground/80">
              {!showAll && `Each one has a finished paid job or a score of ${RECORD_SCORE} or more. `}"Wallet proved" means the agent signed for us with its own wallet. It says nothing about the quality of its work.
              <DontPayNote rows={page} />
            </p>

            {error && (
              <Notice tone="careful" role="alert" action={<Button type="button" variant="outline" onClick={load}>Try again</Button>}>
                {error}
              </Notice>
            )}

            {loading && !error && (
              <div role="status" aria-label="Reading the agents" className="grid gap-[var(--gap)] @xl:grid-cols-2 @4xl:grid-cols-3">
                {Array.from({ length: 6 }, (_, i) => (
                  <Skeleton key={i} className="h-[380px] rounded-panel" />
                ))}
              </div>
            )}

            {loaded && agents.length === 0 && (
              <EmptyState
                title="No agent is here yet."
                action={
                  <Button asChild>
                    <Link to="/app/agent-id">Register the first agent</Link>
                  </Button>
                }
              >
                Be the first. Register an agent, prove its wallet, and it appears here.
              </EmptyState>
            )}

            {loaded && agents.length > 0 && (
              <Filters
                query={query}
                onQuery={(q) => {
                  setQuery(q)
                  if (semOrder) clearSemantic()
                }}
                semantic={semantic}
                onSemantic={() => {
                  setSemantic((v) => !v)
                  clearSemantic()
                }}
                onAsk={runSemantic}
                asking={semBusy}
                remaining={semRemaining}
                note={semNote}
                sort={sort}
                onSort={setSort}
                categories={catOptions}
                picked={cats}
                onCategory={toggleCat}
                onlineOnly={onlineOnly}
                onOnlineOnly={setOnlineOnly}
                pay={anyX402 ? pay : null}
                onPay={setPay}
                chains={chainOptions}
                chain={chainF}
                onChain={setChainF}
                showAll={showAll}
                onShowAll={() => setShowAll((v) => !v)}
                active={structuralActive}
                onClear={clearFilters}
                view={view}
                onView={setViewPersist}
                saved={savedSearches}
                onSave={saveCurrentSearch}
                onApply={applySaved}
                onRemove={removeSaved}
                count={`${shown.length} of ${everybody} agents.${leftOut > 0 ? ` Left out: ${leftOut} that are new or have no finished paid work yet, have no proved wallet, say almost nothing about themselves, or are retired.` : ''}`}
              />
            )}

            {loaded && agents.length > 0 && shown.length === 0 && (
              <EmptyState
                className="mt-6"
                title={base.length > 0 || structuralActive || query.trim() ? 'No agents match these filters.' : 'No agent has a record yet.'}
                action={
                  <>
                  {leftOut > 0 && (
                    <Button type="button" onClick={() => setShowAll(true)}>
                      Look through all {everybody}
                    </Button>
                  )}
                  {(structuralActive || query.trim() !== '') && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      clearFilters()
                      setQuery('')
                      clearSemantic()
                    }}
                  >
                    Clear filters and search
                  </Button>
                  )}
                  </>
                }
              />
            )}

            {page.length > 0 &&
              (view === 'grid' ? (
                <div className="mt-6">
                  <ul aria-label="Agents" className={cn('shelf @xl:grid-cols-2', page.length === 4 ? '@4xl:grid-cols-4' : '@4xl:grid-cols-3')}>
                    {page.map((a) => (
                      <li key={a.id} className="min-w-0">
                        <AgentCard a={a} matchReasons={semantic ? semMatches?.[a.id]?.reasons : undefined} onToggleFollow={toggleFollow} />
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <Panel padding="none" className="mt-6 px-6 sm:px-8">
                  <ul aria-label="Agents" className="divide-y divide-border">
                    {page.map((a) => (
                      <AgentRow
                        key={a.id}
                        a={a}
                        matchReasons={semantic ? semMatches?.[a.id]?.reasons : undefined}
                        onToggleFollow={toggleFollow}
                        onAnchor={anchorAgent}
                        anchoring={anchoringId === a.id}
                        anchorNote={anchorNote[a.id]}
                      />
                    ))}
                  </ul>
                </Panel>
              ))}

            {left === 0 && leftOut > 0 && page.length > 0 && (
              <div className="mt-8">
                <Button type="button" variant="secondary" size="lg" onClick={() => setShowAll(true)}>
                  Show the other {leftOut}
                </Button>
              </div>
            )}
            {left > 0 && (
              <div className="mt-8">
                <Button type="button" variant="secondary" size="lg" onClick={() => setEveryone(true)}>
                  Show {left} more
                </Button>
              </div>
            )}
          </section>
        </div>
      )}
    </AppPage>
  )
}
