import { useEffect, useRef, useState } from 'react'
import { cn } from '../../lib/utils'
import { Rail } from '../site/Rail'

/*
 * The palette as a skyline: every colour is a block standing on the rail, and its height is how
 * much of a page it may take. Press a block to copy its value.
 */
const COLOURS: readonly { name: string; hex: string; use: string; h: string; light?: boolean }[] = [
  { name: 'Cream', hex: '#f2f2ee', use: 'The page', h: 'h-[340px] sm:h-[420px]', light: true },
  { name: 'Ink', hex: '#192837', use: 'Words and blocks', h: 'h-[280px] sm:h-[340px]' },
  { name: 'Sand', hex: '#cfc8c5', use: 'The rail', h: 'h-[190px] sm:h-[220px]', light: true },
  { name: 'Violet', hex: '#7342e2', use: 'The one action', h: 'h-[160px] sm:h-[180px]' },
  { name: 'Green', hex: '#047857', use: 'OK to pay', h: 'h-[132px] sm:h-[140px]' },
  { name: 'Amber', hex: '#a84a06', use: 'Be careful', h: 'h-[132px] sm:h-[140px]' },
  { name: 'Red', hex: '#c22020', use: "Don't pay", h: 'h-[132px] sm:h-[140px]' },
]

export default function Colours() {
  const [copied, setCopied] = useState<string | null>(null)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const copy = async (hex: string) => {
    try {
      await navigator.clipboard.writeText(hex)
      setCopied(hex)
    } catch {
      setCopied('no')
    }
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(null), 1600)
  }
  return (
    <div>
      <ul className="no-scrollbar -mx-5 flex items-end gap-2 overflow-x-auto px-5 sm:mx-0 sm:grid sm:grid-cols-7 sm:gap-3 sm:px-0">
        {COLOURS.map((c) => (
          <li key={c.hex} className="w-[116px] shrink-0 sm:w-auto">
            <button
              type="button"
              onClick={() => void copy(c.hex)}
              aria-label={`${c.name}, ${c.hex}, ${c.use}. Copy the value.`}
              className={cn(
                'flex w-full flex-col justify-end rounded-t-[22px] px-4 pb-4 text-left transition-[padding] duration-200 ease-[var(--ease-enter)] hover:pb-6 focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-[#a884ff] sm:rounded-t-[28px] motion-reduce:transition-none',
                c.h,
                c.light ? 'text-ink' : 'text-white',
                c.name === 'Cream' && 'ring-1 ring-inset ring-ink/15',
              )}
              style={{ backgroundColor: c.hex }}
            >
              <span className="text-lg font-semibold tracking-[-0.01em]">{c.name}</span>
              <span className="font-mono text-sm">{copied === c.hex ? 'copied' : c.hex}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="rail-bleed">
        <Rail height={20} />
      </div>
      <ul className="no-scrollbar -mx-5 mt-5 flex gap-2 overflow-x-auto px-5 text-[15px] text-foreground/75 sm:mx-0 sm:grid sm:grid-cols-7 sm:gap-3 sm:px-0">
        {COLOURS.map((c) => (
          <li key={c.hex} className="w-[116px] shrink-0 sm:w-auto sm:px-1">
            {c.use}
          </li>
        ))}
      </ul>
      <p role="status" className="sr-only">
        {copied === 'no' ? 'The browser did not allow copying.' : copied ? `${copied} copied` : ''}
      </p>
    </div>
  )
}
