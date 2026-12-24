import { type ReactNode } from 'react'
import { Band } from '../site/Band'
import { CodeBlock } from '../site/CodeBlock'
import { StandingObject } from '../site/ObjectPicture'
import { type ObjectName } from '../site/objects'
import { RunRail } from '../site/Rail'
import { DisplayHeading } from '../ui/display'

/**
 * The same check for a machine: the words on the left with an object standing under them, the
 * commands on the right, all of it on the rail that ends the page.
 */
export type Command = { title: string; note?: string; code: string }

/** The plug lies long and flat: at the size of the others it would reach over its column. */
const SIZE: Partial<Record<ObjectName, number>> = { plug: 0.56 }

export default function ForAgents({ title, lede, object, commands, children }: { title: string; lede: ReactNode; object: ObjectName; commands: readonly Command[]; children?: ReactNode }) {
  return (
    <Band tone="ink" stand id="for-agents">
      <div className="grid-12">
        <div className="flex flex-col lg:col-span-4">
          <DisplayHeading className="relative z-[1] lg:text-[2.5rem]">{title}</DisplayHeading>
          <p className="relative z-[1] mt-4 max-w-[34ch] text-body text-foreground/80">{lede}</p>
          <div className="mt-auto hidden pt-14 lg:block">
            <StandingObject name={object} size={SIZE[object] ?? 0.74} align="left" decorative sizes="(min-width: 1024px) 900px, 0px" />
          </div>
        </div>
        <div className="relative z-[1] min-w-0 lg:col-span-8 lg:pb-14">
          <div className="space-y-[var(--gap)]">
            {commands.map((c) => (
              <CodeBlock key={c.title} title={c.title} note={c.note} code={c.code} className="rise bg-card" />
            ))}
          </div>
          {children && <div className="mt-8 max-w-[68ch] text-body text-foreground/80">{children}</div>}
        </div>
      </div>
      <RunRail from="right" className="rail-bleed max-lg:mt-14" />
    </Band>
  )
}
