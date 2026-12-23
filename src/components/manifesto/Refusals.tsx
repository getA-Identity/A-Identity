import type { ReactNode } from 'react'
import { ObjectPicture } from '../site/ObjectPicture'
import type { ObjectName } from '../site/objects'
import { Shelf } from '../site/Shelf'
import { cn } from '../../lib/utils'
import { REFUSALS } from './content'

/**
 * Four refusals, each with where the code says no. The first stands with the open safe (we hold
 * nothing) and the last with the stack of records (every number is read from one).
 */
const PICTURE: Record<number, ObjectName> = { 0: 'safe', 3: 'record' }

export function Refusals() {
  return (
    <Shelf cols={2}>
      {REFUSALS.map((r, i) => (
        <Refusal key={r.title} title={r.title} object={PICTURE[i]}>
          {r.enforced}
        </Refusal>
      ))}
    </Shelf>
  )
}

function Refusal({ title, object, children }: { title: string; object?: ObjectName; children: ReactNode }) {
  return (
    <li>
      <div className={cn('flex h-full flex-col overflow-hidden rounded-t-[32px] px-7 pt-8 sm:px-10 sm:pt-10', object ? 'bg-ink text-cream' : 'bg-card pb-10 sm:pb-12')}>
        <h3 className="max-w-[18ch] text-[clamp(1.5rem,1.2rem+1.2vw,2.125rem)] font-semibold leading-[1.1] tracking-[-0.03em] [text-wrap:balance]">{title}</h3>
        <p className={cn('relative z-10 mt-4 max-w-[52ch] text-[17px] leading-[1.6]', object ? 'text-cream/80' : 'text-foreground/75')}>{children}</p>
        {object && <ObjectPicture name={object} decorative sizes="(min-width: 1024px) 560px, 92vw" className="mx-auto -mb-[13%] -mt-[7%] w-[84%] max-w-none [mask-image:linear-gradient(to_bottom,transparent_6%,#000_26%)]" />}
      </div>
    </li>
  )
}
