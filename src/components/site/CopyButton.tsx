import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { cn } from '../../lib/utils'

/** Puts one thing on the clipboard and says so in the same place, in words. */
export function CopyButton({ value, label = 'Copy', what, className }: { value: string; label?: string; /** What is copied, for a screen reader: "Copy the address". */ what?: string; className?: string }) {
  const [done, setDone] = useState<'yes' | 'no' | null>(null)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const copy = async () => {
    window.clearTimeout(timer.current)
    try {
      await navigator.clipboard.writeText(value)
      setDone('yes')
    } catch {
      // Some browsers and every insecure page refuse: say so instead of pretending.
      setDone('no')
    }
    timer.current = window.setTimeout(() => setDone(null), 1800)
  }
  return (
    <button
      type="button"
      data-copy=""
      onClick={() => void copy()}
      className={cn('inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-small font-medium text-foreground/85 transition-colors duration-150 hover:bg-foreground/[0.07] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring', className)}
    >
      {done === 'yes' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
      <span aria-live="polite">{done === 'yes' ? 'Copied' : done === 'no' ? 'Could not copy' : label}</span>
      {what && !done && <span className="sr-only">: {what}</span>}
    </button>
  )
}
