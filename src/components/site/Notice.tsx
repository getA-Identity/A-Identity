import { type ReactNode } from 'react'
import { CircleAlert, CircleCheck, Info, OctagonX } from 'lucide-react'
import { cn } from '../../lib/utils'

/** Something the reader has to know before going on. One idea, in plain words. */
const TONE = {
  plain: { box: 'bg-foreground/[0.06]', icon: 'text-foreground/70', Icon: Info },
  good: { box: 'bg-ok/10', icon: 'text-ok', Icon: CircleCheck },
  careful: { box: 'bg-warn/10', icon: 'text-warn', Icon: CircleAlert },
  stop: { box: 'bg-danger/10', icon: 'text-danger', Icon: OctagonX },
} as const

export function Notice({ tone = 'plain', title, children, action, className, role }: { tone?: keyof typeof TONE; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string; role?: 'status' | 'alert' }) {
  const { box, icon, Icon } = TONE[tone]
  return (
    <div role={role} className={cn('flex gap-3.5 rounded-[20px] px-5 py-4 text-[16px] leading-relaxed', box, className)}>
      <Icon size={20} aria-hidden="true" className={cn('mt-[3px] shrink-0', icon)} />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cn('text-foreground/80', title && 'mt-0.5')}>{children}</div>}
        {action && <div className="mt-3">{action}</div>}
      </div>
    </div>
  )
}
