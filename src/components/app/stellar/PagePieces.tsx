/** What the Arc and the Stellar vault page share around the reading: its head, its wait, its refusals. */
import type { ReactNode } from 'react'
import { Loader2, RefreshCw } from 'lucide-react'
import { Notice } from '../../site/Notice'
import { Button } from '../../ui/button'
import { Skeleton } from '../../ui/skeleton'

export function VaultHead({ title, tags, busy, onRefresh }: { title: ReactNode; tags: ReactNode; busy: string | null; onRefresh: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-title font-semibold">{title}</h2>
        {tags}
      </div>
      <Button variant="secondary" onClick={onRefresh} disabled={busy !== null}>
        {busy !== null ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={17} aria-hidden="true" />}
        {busy ?? 'Refresh'}
      </Button>
    </div>
  )
}

/** Something the page refused or could not do: what it was, then the one thing to do about it. */
export function Problem({ title, next, children }: { title: ReactNode; next: ReactNode; children?: ReactNode }) {
  return (
    <Notice tone="stop" role="alert" title={title}>
      {children}
      <p className={children ? 'mt-2' : undefined}>
        <span className="font-semibold text-foreground">Next step: </span>
        {next}
      </p>
    </Notice>
  )
}

/** The reading's own shape while it is on its way, so nothing jumps when the numbers land. */
export function ReadingSoon({ children }: { children?: ReactNode }) {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Reading the vault">
      <Skeleton className="h-[560px] w-full rounded-panel" />
      {children}
    </div>
  )
}
