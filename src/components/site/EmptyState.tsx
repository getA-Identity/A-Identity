import { type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Owl, OwlOnDisc, type OwlPose } from './Owl'
import { Rail } from './Rail'

/**
 * Nothing here yet, or something did not answer. The owl rests on a short length of rail, one
 * sentence says what is true, and there is one thing to do next.
 *
 * resting: nothing here, or an error. thinking: still waiting for something. neutral: a start.
 */
export function EmptyState({ pose = 'resting', title, children, action, width = 150, className, role }: { pose?: OwlPose; title: ReactNode; children?: ReactNode; action?: ReactNode; width?: number; className?: string; role?: 'status' | 'alert' }) {
  return (
    <div role={role} className={cn('flex flex-col items-center text-center', className)}>
      <div className="w-full max-w-[340px] overflow-hidden px-4 pb-3 pt-4">
        <OwlOnDisc className="mx-auto -mb-[3px] w-fit">
          <Owl pose={pose} width={width} decorative />
        </OwlOnDisc>
        <Rail height={13} className="rounded-[3px]" />
      </div>
      <p className="mt-3 text-[clamp(1.25rem,1.14rem+0.5vw,1.5rem)] font-semibold leading-tight tracking-[-0.018em]">{title}</p>
      {children && <div className="mt-2 max-w-[44ch] text-[17px] leading-relaxed text-foreground/75">{children}</div>}
      {action && <div className="mt-6 flex flex-wrap justify-center gap-3">{action}</div>}
    </div>
  )
}
