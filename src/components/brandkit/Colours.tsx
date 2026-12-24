import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Shelf } from '../site/Shelf'
import { cn } from '../../lib/utils'

/*
 * The palette: seven blocks of one size on the rail, and in the eighth place what the three answers
 * turn into on a dark ground. Press a block to copy its value. How much of a
 * page a colour may take is the strip above them, `share` in the order of the palette.
 */
const COLOURS: readonly { name: string; hex: string; use: string; share: number; light?: boolean }[] = [
  { name: 'Cream', hex: '#f2f2ee', use: 'The page', share: 42, light: true },
  { name: 'Ink', hex: '#192837', use: 'Words and blocks', share: 34 },
  { name: 'Sand', hex: '#cfc8c5', use: 'The track', share: 22, light: true },
  { name: 'Violet', hex: '#7342e2', use: 'The one action', share: 18 },
  { name: 'Green', hex: '#047857', use: 'OK to pay', share: 14 },
  { name: 'Amber', hex: '#a84a06', use: 'Be careful', share: 14 },
  { name: 'Red', hex: '#c22020', use: "Don't pay", share: 14 },
]

/** Green, amber and red as they are on a dark ground. */
const ON_DARK = ['#34d399', '#fbbf24', '#f87171'] as const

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
      <p className="text-small text-foreground/75">How much of a page each one may take</p>
      <div aria-hidden="true" className="draw-line mb-[var(--head)] mt-3 flex h-7 overflow-hidden rounded-full border border-border">
        {COLOURS.map((c) => (
          <span key={c.hex} style={{ flexGrow: c.share, backgroundColor: c.hex }} />
        ))}
      </div>
      <Shelf cols={4} label="The palette" className="grid-cols-2">
        {COLOURS.map((c) => (
          <li key={c.hex}>
            <button
              type="button"
              onClick={() => void copy(c.hex)}
              aria-label={`${c.name}, ${c.hex}, ${c.use}. Copy the value.`}
              className={cn(
                'rise block-hit group flex h-full min-h-[220px] w-full cursor-pointer flex-col rounded-t-panel border border-b-0 border-transparent p-5 text-left focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-current sm:min-h-[260px] sm:p-8',
                c.light ? 'swatch-light' : 'swatch-dark',
                c.name === 'Cream' && 'border-border',
              )}
              style={{ backgroundColor: c.hex }}
            >
              <span className="text-title font-semibold">{c.name}</span>
              <span className="mt-1 text-small">{c.use}</span>
              <span className="mt-auto flex items-center justify-between gap-2 font-mono text-small">
                {copied === c.hex ? 'copied' : c.hex}
                {copied === c.hex ? <Check size={18} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" className="opacity-70 transition-opacity group-hover:opacity-100" />}
              </span>
            </button>
          </li>
        ))}
        <li>
          <div className="rise flex h-full min-h-[220px] flex-col rounded-t-panel bg-card p-5 text-card-foreground sm:min-h-[260px] sm:p-8">
            <h3 className="text-title font-semibold">On dark</h3>
            <p className="mt-1 text-small">The three answers, lighter, so that they can still be read.</p>
            <ul className="mt-auto grid gap-1 pt-3 font-mono text-small">
              {ON_DARK.map((hex) => (
                <li key={hex} className="flex items-center gap-2.5">
                  <span aria-hidden="true" className="h-4 w-4 rounded-full" style={{ backgroundColor: hex }} />
                  {hex}
                </li>
              ))}
            </ul>
          </div>
        </li>
      </Shelf>
      <p role="status" className="sr-only">
        {copied === 'no' ? 'The browser did not allow copying.' : copied ? `${copied} copied` : ''}
      </p>
    </div>
  )
}
