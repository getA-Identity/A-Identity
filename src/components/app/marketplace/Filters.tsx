import { useState, type ReactNode } from 'react'
import { ChevronDown, LayoutGrid, List, Search, X } from 'lucide-react'
import { CHAIN_BY_ID, type ChainId } from '../../../lib/chains'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { Notice } from '../../site/Notice'
import { categoryDescription } from '../agent/register-constants'
import { PAY_LABELS, SORT_KEYS, SORT_LABELS, type PayFilter, type SavedSearch, type SortKey } from './types'

/**
 * Finding an agent: one field, then one row of filters that wraps. Every option here comes from
 * the agents that are loaded, so nothing can be chosen that no agent has.
 */

const PILL =
  'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-small transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'
const OFF = 'bg-foreground/[0.07] hover:bg-foreground/[0.12]'
const ON = 'bg-foreground font-medium text-background hover:bg-foreground/85'

/** A filter that is on or off. */
function Switch({ on, onClick, children, ...rest }: { on: boolean; onClick: () => void; children: ReactNode; 'aria-expanded'?: boolean; 'aria-controls'?: string }) {
  return (
    <button type="button" aria-pressed={rest['aria-expanded'] === undefined ? on : undefined} onClick={onClick} className={cn(PILL, on ? ON : OFF)} {...rest}>
      {children}
    </button>
  )
}

/** The browser's own select, dressed as a pill. `on` when something other than "all" is chosen. */
function Choice({ label, value, onChange, on, children }: { label: string; value: string; onChange: (v: string) => void; on: boolean; children: ReactNode }) {
  return (
    <span className="relative inline-flex">
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cn(PILL, 'appearance-none py-0 !pr-10 ![background-image:none] [&>option]:bg-card [&>option]:text-foreground', on ? ON : OFF)}>
        {children}
      </select>
      <ChevronDown size={17} aria-hidden="true" className={cn('pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2', on && 'text-background')} />
    </span>
  )
}

export default function Filters(p: {
  query: string
  onQuery: (q: string) => void
  /** The search that reads a whole sentence, asked of the server. */
  semantic: boolean
  onSemantic: () => void
  onAsk: () => void
  asking: boolean
  remaining: number | null
  note: string | null
  sort: SortKey
  onSort: (s: SortKey) => void
  categories: [string, number][]
  picked: string[]
  onCategory: (c: string) => void
  onlineOnly: boolean
  onOnlineOnly: (v: boolean) => void
  /** Present only when at least one agent takes x402. */
  pay: PayFilter | null
  onPay: (v: PayFilter) => void
  chains: string[]
  chain: string
  onChain: (v: string) => void
  showAll: boolean
  onShowAll: () => void
  active: boolean
  onClear: () => void
  view: 'list' | 'grid'
  onView: (v: 'list' | 'grid') => void
  saved: SavedSearch[]
  onSave: () => void
  onApply: (s: SavedSearch) => void
  onRemove: (name: string) => void
  count: string
}) {
  const [openCats, setOpenCats] = useState(false)
  return (
    <div>
      <form
        role="search"
        className="flex flex-wrap items-center gap-2.5"
        onSubmit={(e) => {
          e.preventDefault()
          if (p.semantic) p.onAsk()
        }}
      >
        <div className="relative min-w-0 flex-1 basis-[200px]">
          <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-foreground/75" />
          <Input
            type="search"
            value={p.query}
            onChange={(e) => p.onQuery(e.target.value)}
            aria-label="Search agents"
            placeholder={p.semantic ? 'What do you need an agent for?' : 'Name, category or skill'}
            className="min-h-[52px] rounded-full pl-11"
          />
        </div>
        {p.semantic && (
          <Button type="submit" size="lg" disabled={p.asking || !p.query.trim()}>
            {p.asking ? 'Asking...' : 'Ask'}
          </Button>
        )}
      </form>
      <p className="mt-1 flex flex-wrap items-center gap-x-4 text-small text-foreground/75">
        <button type="button" aria-pressed={p.semantic} onClick={p.onSemantic} className="inline-flex min-h-11 cursor-pointer items-center font-medium text-accent underline-offset-4 hover:underline">
          {p.semantic ? 'Back to searching by name' : 'Describe it in your own words'}
        </button>
        <span>
          {p.semantic && p.remaining != null ? `${p.remaining} free search${p.remaining === 1 ? '' : 'es'} of this kind left today` : '5 free a day'}
        </span>
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Switch on={p.picked.length > 0} onClick={() => setOpenCats((v) => !v)} aria-expanded={openCats} aria-controls="market-categories">
          {p.picked.length === 0 ? 'Any category' : p.picked.length === 1 ? p.picked[0] : `${p.picked.length} categories`}
          <ChevronDown size={17} aria-hidden="true" className={cn('transition-transform duration-200 motion-reduce:transition-none', openCats && 'rotate-180')} />
        </Switch>
        {p.chains.length > 0 && (
          <Choice label="Network" value={p.chain} onChange={p.onChain} on={p.chain !== 'all'}>
            <option value="all">Any network</option>
            {p.chains.map((c) => (
              <option key={c} value={c}>
                {CHAIN_BY_ID[c as ChainId]?.shortName ?? c}
              </option>
            ))}
          </Choice>
        )}
        {p.pay !== null && (
          <Choice label="How it is paid" value={p.pay} onChange={(v) => p.onPay(v as PayFilter)} on={p.pay !== 'all'}>
            <option value="all">Any payment</option>
            <option value="escrow">Paid {PAY_LABELS.escrow}</option>
            <option value="x402">Paid {PAY_LABELS.x402}</option>
          </Choice>
        )}
        <Switch on={p.onlineOnly} onClick={() => p.onOnlineOnly(!p.onlineOnly)}>
          Can be called directly
        </Switch>
        <Switch on={p.showAll} onClick={p.onShowAll}>
          Show the rest too
        </Switch>
        <Choice label="Order" value={p.sort} onChange={(v) => p.onSort(v as SortKey)} on={p.sort !== 'default'}>
          {SORT_KEYS.map((k) => (
            <option key={k} value={k}>
              {k === 'default' ? 'Default order' : SORT_LABELS[k]}
            </option>
          ))}
        </Choice>
        {p.active && (
          <button type="button" onClick={p.onClear} className={cn(PILL, 'px-3 hover:bg-foreground/[0.06]')}>
            <X size={16} aria-hidden="true" /> Clear filters
          </button>
        )}
      </div>

      {openCats && (
        <ul id="market-categories" className="mt-3 grid gap-x-8 rounded-card bg-card px-5 py-3 @2xl:grid-cols-2 sm:px-6">
          {p.categories.map(([c, n]) => (
            <li key={c}>
              <label className="flex min-h-[52px] cursor-pointer items-start gap-3 py-2.5">
                <input type="checkbox" checked={p.picked.includes(c)} onChange={() => p.onCategory(c)} className="mt-0.5 h-5 w-5 shrink-0" style={{ accentColor: 'var(--color-accent)' }} />
                <span className="min-w-0 text-body leading-snug">
                  {c} <span className="tabular-nums text-foreground/75">({n})</span>
                  {/* What this category sells, for a category we have words for. Nothing for one we do not. */}
                  {categoryDescription(c) && <span className="block text-small text-foreground/75">{categoryDescription(c)}</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}

      {p.saved.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-small">
          <span className="text-foreground/75">Saved searches</span>
          {p.saved.map((s) => (
            <span key={s.name} className="inline-flex max-w-full items-center rounded-full bg-card">
              <button type="button" onClick={() => p.onApply(s)} className="min-h-11 min-w-0 cursor-pointer truncate rounded-l-full pl-4 pr-1.5 underline-offset-4 hover:underline">
                {s.name}
              </button>
              <button type="button" onClick={() => p.onRemove(s.name)} aria-label={`Delete saved search ${s.name}`} className="grid h-11 w-10 shrink-0 cursor-pointer place-items-center rounded-r-full text-foreground/75 hover:text-danger">
                <X size={16} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}

      {p.note && (
        <Notice tone="careful" role="status" className="mt-4">
          {p.note}
        </Notice>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <p aria-live="polite" className="min-w-0 max-w-[72ch] flex-1 basis-[280px] text-small text-foreground/75">
          {p.count}
        </p>
        <div className="flex items-center gap-1">
          <button type="button" onClick={p.onSave} className="mr-2 inline-flex min-h-11 cursor-pointer items-center rounded-lg text-small font-medium underline-offset-4 hover:underline">
            Save this search
          </button>
          {(
            [
              ['grid', LayoutGrid, 'Show as blocks'],
              ['list', List, 'Show as a list'],
            ] as const
          ).map(([v, Icon, label]) => (
            <button key={v} type="button" aria-pressed={p.view === v} aria-label={label} title={label} onClick={() => p.onView(v)} className={cn('grid h-11 w-11 cursor-pointer place-items-center rounded-full transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring', p.view === v ? 'bg-row text-accent' : 'text-foreground/75 hover:text-foreground')}>
              <Icon size={19} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
