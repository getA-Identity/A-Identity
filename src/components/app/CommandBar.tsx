import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CornerDownLeft, Search, X } from 'lucide-react'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'

/**
 * "Go to": one place to type what you want instead of looking for the screen that has it.
 *
 * It is not a chat box. It does not interpret language and calls no model, it routes. Something
 * that looks like it understands you and then does not is worse than nothing, so this one only
 * claims what it does.
 *
 * Two kinds of entry:
 *   - commands, which go somewhere or start something
 *   - a lookup, when what you typed looks like an agent id or a wallet address, which opens
 *     the public explorer for it
 */
type Cmd = {
  id: string
  label: string
  hint: string
  keywords: string
  /** Where it goes, or what it does. */
  to?: string
  run?: () => void
}

/** Things to do, each on the screen where it is done. The screens themselves come from the menu. */
const TASKS: Cmd[] = [
  { id: 'pay', label: 'New payment', hint: 'Payments', to: '/app/settlements', keywords: 'pay send transfer usdc payment new' },
  { id: 'approve', label: 'Review what is waiting', hint: 'Payments', to: '/app/settlements', keywords: 'approve pending queue waiting review' },
  { id: 'limits', label: 'Change limits', hint: 'Limits', to: '/app/permissions', keywords: 'limit cap permission policy allow spend daily' },
  { id: 'freeze', label: 'Freeze all activity', hint: 'Limits', to: '/app/permissions', keywords: 'freeze stop pause halt emergency panic' },
]

/** Other words people type for a screen, by its address. A screen without a line here is still
 *  found by its name. */
const ALSO: Record<string, string> = {
  '/app': 'home dashboard overview status start',
  '/app/checks': 'checks receipts algorand paid verify risk history',
  '/app/agent-id': 'identity passport erc-8004 kya register verify reputation score picture',
  '/app/permissions': 'rules cap permission policy decisions spend daily',
  '/app/marketplace': 'marketplace hire agent worker ranking',
  '/app/wallet': 'balance usdc fund faucet address money',
  '/app/settlements': 'pay send transfer receipts settlements history',
  '/app/earnings': 'revenue income paid jobs gateway',
  '/app/vault/stellar': 'locked box freeze withdraw owner',
  '/app/vault/arc': 'locked box freeze withdraw owner',
  '/app/profile': 'account photo avatar picture me you wallets sign in',
}

/** An agent id (#849980, eip155:...), or a 0x wallet address. */
function looksLikeAgent(q: string): boolean {
  const s = q.trim()
  return /^#?\d{3,}$/.test(s) || /^0x[0-9a-fA-F]{6,}$/.test(s) || /^eip155:/.test(s)
}

export default function CommandBar({
  open,
  onClose,
  pages,
  onTour,
  onLogout,
}: {
  open: boolean
  onClose: () => void
  /** The screens of the menu, by the names they have there. */
  pages: readonly { to: string; label: string }[]
  /** Shows the open screen around. Left out on a screen without a tour. */
  onTour?: () => void
  /** Left out when nobody is signed in. */
  onLogout?: () => void
}) {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  const commands = useMemo<Cmd[]>(
    () => [
      ...TASKS,
      ...pages.map((p) => ({ id: p.to.slice(1).replace(/\W+/g, '-'), label: p.label, hint: 'Screen', to: p.to, keywords: ALSO[p.to] ?? '' })),
      ...(onTour ? [{ id: 'tour', label: 'Show me around this screen', hint: 'Help', run: onTour, keywords: 'help tour guide how explain' }] : []),
      { id: 'faq', label: 'Questions and answers', hint: 'Help', to: '/faq', keywords: 'help faq support how' },
      { id: 'contact', label: 'Write to us', hint: 'Help', to: '/contact', keywords: 'help contact support problem mail' },
      ...(onLogout ? [{ id: 'logout', label: 'Log out', hint: 'Account', run: onLogout, keywords: 'logout sign out leave exit' }] : []),
    ],
    [pages, onTour, onLogout],
  )

  const results = useMemo(() => {
    const s = q.trim().toLowerCase()
    const lookup: Cmd[] = looksLikeAgent(q)
      ? [{
          id: 'lookup',
          label: `Look up ${q.trim()}`,
          hint: 'Public record',
          to: `/explorer?q=${encodeURIComponent(q.trim().replace(/^#/, ''))}`,
          keywords: '',
        }]
      : []
    if (!s) return [...lookup, ...commands]
    const found = commands.filter((c) => `${c.label} ${c.hint} ${c.keywords}`.toLowerCase().includes(s))
    // What is called that comes before what only has to do with it.
    const named = (c: Cmd) => (c.label.toLowerCase().includes(s) ? 0 : 1)
    return [...lookup, ...found.sort((a, b) => named(a) - named(b))]
  }, [q, commands])

  useEffect(() => setActive(0), [q])

  useEffect(() => {
    if (!open) return
    setQ('')
    setActive(0)
    // When it closes, focus goes back to where it was.
    const before = document.activeElement as HTMLElement | null
    const t = setTimeout(() => inputRef.current?.focus(), 20)
    return () => {
      clearTimeout(t)
      if (before?.isConnected) before.focus({ preventScroll: true })
    }
  }, [open])

  const run = useCallback(
    (c: Cmd | undefined) => {
      if (!c) return
      onClose()
      if (c.run) c.run()
      else if (c.to) navigate(c.to)
    },
    [navigate, onClose],
  )

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); return }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(results.length - 1, i + 1)); return }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); return }
    // Two stops only, the field and the close button, so Tab goes from one to the other.
    const onField = e.target === inputRef.current
    if (e.key === 'Tab') { e.preventDefault(); if (onField) (e.currentTarget as HTMLElement).querySelector('button')?.focus(); else inputRef.current?.focus(); return }
    if (e.key === 'Enter' && onField) { e.preventDefault(); run(results[active]) }
  }

  // Keep the highlighted row in view when arrowing past the fold.
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  if (!open) return null

  return (
    <div
      className="cn-scrim fixed inset-0 z-50 flex items-start justify-center bg-[rgb(15_26_38/0.6)] px-4 pt-[10vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Go to" onKeyDown={onKeyDown} className="cn-pop-in w-full max-w-xl overflow-hidden rounded-panel bg-card shadow-[0_24px_60px_-20px_rgba(15,26,38,0.55)]">
        <div className="flex items-center gap-3 border-b border-border pl-5 pr-3">
          <Search size={20} aria-hidden="true" className="shrink-0 text-foreground/75" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            role="combobox"
            aria-expanded="true"
            aria-controls="command-list"
            aria-activedescendant={results[active] ? `command-${results[active].id}` : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
            placeholder="A screen, or an agent's number"
            aria-label="Type a command, or paste an agent's number"
            className="min-w-0 flex-1 bg-transparent py-5 text-body outline-hidden placeholder:text-foreground/70"
          />
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X size={20} aria-hidden="true" />
          </Button>
        </div>

        <ul ref={listRef} id="command-list" role="listbox" aria-label="Where to go" className="max-h-[56vh] overflow-y-auto overscroll-contain p-2.5">
          {results.length === 0 && <li className="px-4 py-8 text-center text-body text-foreground/75">Nothing matches that. Try "pay", "vault", "help" or an agent's number.</li>}
          {results.map((c, i) => (
            <li
              key={c.id}
              id={`command-${c.id}`}
              data-i={i}
              role="option"
              aria-selected={i === active}
              onMouseMove={() => i !== active && setActive(i)}
              onClick={() => run(c)}
              className={cn('flex min-h-12 cursor-pointer items-center justify-between gap-5 rounded-card px-4 py-2', i === active && 'bg-row')}
            >
              <span className="min-w-0 truncate text-body font-medium">{c.label}</span>
              <span className="flex shrink-0 items-center gap-2.5 text-small text-foreground/75">
                {c.hint}
                <CornerDownLeft size={16} aria-hidden="true" className={cn('hidden sm:block', i !== active && 'invisible')} />
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
