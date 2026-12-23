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
  to: string
  keywords: string
}

const COMMANDS: Cmd[] = [
  { id: 'pay', label: 'New payment', hint: 'Payments', to: '/app/settlements', keywords: 'pay send transfer usdc payment new' },
  { id: 'approve', label: 'Review what is waiting', hint: 'Payments', to: '/app/settlements', keywords: 'approve pending queue waiting review' },
  { id: 'limits', label: 'Change limits', hint: 'Limits', to: '/app/permissions', keywords: 'limit cap permission policy allow spend daily' },
  { id: 'freeze', label: 'Freeze all activity', hint: 'Limits', to: '/app/permissions', keywords: 'freeze stop pause halt emergency panic' },
  { id: 'overview', label: 'Overview', hint: 'Screen', to: '/app', keywords: 'home dashboard overview status' },
  { id: 'checks', label: 'Checks my agent paid for', hint: 'Checks', to: '/app/checks', keywords: 'checks receipts algorand paid verify risk history' },
  { id: 'identity', label: 'Agent ID', hint: 'Screen', to: '/app/agent-id', keywords: 'identity passport erc-8004 kya register verify reputation' },
  { id: 'wallet', label: 'Wallet', hint: 'Screen', to: '/app/wallet', keywords: 'wallet balance usdc fund faucet' },
  { id: 'market', label: 'Marketplace', hint: 'Screen', to: '/app/marketplace', keywords: 'marketplace hire agent worker' },
  { id: 'profile', label: 'Your profile', hint: 'Screen', to: '/app/profile', keywords: 'profile account photo avatar picture me you' },
  { id: 'earnings', label: 'Earnings', hint: 'Screen', to: '/app/earnings', keywords: 'earnings revenue paid jobs gateway' },
]

/** An agent id (#849980, eip155:...), or a 0x wallet address. */
function looksLikeAgent(q: string): boolean {
  const s = q.trim()
  return /^#?\d{3,}$/.test(s) || /^0x[0-9a-fA-F]{6,}$/.test(s) || /^eip155:/.test(s)
}

export default function CommandBar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  const results = useMemo(() => {
    const s = q.trim().toLowerCase()
    const lookup: Cmd[] = looksLikeAgent(q)
      ? [{
          id: 'lookup',
          label: `Look up ${q.trim()}`,
          hint: 'In the explorer',
         
          to: `/explorer?q=${encodeURIComponent(q.trim().replace(/^#/, ''))}`,
          keywords: '',
        }]
      : []
    if (!s) return [...lookup, ...COMMANDS]
    return [...lookup, ...COMMANDS.filter((c) => `${c.label} ${c.hint} ${c.keywords}`.toLowerCase().includes(s))]
  }, [q])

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
      navigate(c.to)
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
      className="cn-scrim fixed inset-0 z-50 flex items-start justify-center bg-ink/50 px-4 pt-[10vh] dark:bg-black/60"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Go to" onKeyDown={onKeyDown} className="cn-pop-in w-full max-w-xl overflow-hidden rounded-[28px] bg-card shadow-[0_24px_60px_-20px_rgba(15,26,38,0.55)]">
        <div className="flex items-center gap-3 border-b border-foreground/15 pl-5 pr-3">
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
            placeholder="A screen, or an agent id"
            aria-label="Type a command, or paste an agent id"
            className="min-w-0 flex-1 bg-transparent py-5 text-[17px] outline-hidden placeholder:text-foreground/70"
          />
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X size={20} aria-hidden="true" />
          </Button>
        </div>

        <ul ref={listRef} id="command-list" role="listbox" aria-label="Where to go" className="max-h-[56vh] overflow-y-auto overscroll-contain p-2.5">
          {results.length === 0 && <li className="px-4 py-8 text-center text-base text-foreground/75">Nothing matches that. Try "pay", "limits" or an agent id.</li>}
          {results.map((c, i) => (
            <li
              key={c.id}
              id={`command-${c.id}`}
              data-i={i}
              role="option"
              aria-selected={i === active}
              onMouseMove={() => i !== active && setActive(i)}
              onClick={() => run(c)}
              className={cn('flex min-h-12 cursor-pointer items-center justify-between gap-5 rounded-[18px] px-4 py-2', i === active && 'bg-foreground/[0.08]')}
            >
              <span className="min-w-0 truncate text-[17px] font-medium">{c.label}</span>
              <span className="flex shrink-0 items-center gap-2.5 text-[15px] text-foreground/75">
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
