import { type ReactNode } from 'react'
import { Band, nth } from '../site/Band'
import { CodeBlock } from '../site/CodeBlock'
import { Fold, Folds } from '../site/Fold'
import { StandingObject } from '../site/ObjectPicture'
import { type ObjectName } from '../site/objects'
import { RunRail } from '../site/Rail'
import { DisplayHeading } from '../ui/display'

/**
 * The same check inside the reader's own product: what goes in, what comes back and who decides,
 * in three lines. Everything an engineer needs for it (the calls, the codes, the exact names) is
 * behind one line under them, so it is on the page and in nobody's way.
 */
export type Command = { title: string; note?: string; code: string }
export type Step = { title: string; text: ReactNode }

/** The plug lies long and flat: at the size of the others it would reach over its column. */
const SIZE: Partial<Record<ObjectName, number>> = { plug: 0.56 }

export default function ForAgents({
  title = 'The same check, inside your product.',
  lede = 'Your product asks one question before an agent pays.',
  object,
  steps,
  commands,
  children,
}: {
  title?: string
  lede?: ReactNode
  object: ObjectName
  steps: readonly Step[]
  commands: readonly Command[]
  /** More for developers, under the commands. */
  children?: ReactNode
}) {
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
          <Folds>
            {steps.map((s, i) => (
              <div key={s.title} className="rise grid gap-x-[var(--gap)] gap-y-1 border-b border-border py-6 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]" style={nth(i)}>
                <h3 className="text-sub font-semibold">{s.title}</h3>
                <p className="max-w-[60ch] text-body text-foreground/80">{s.text}</p>
              </div>
            ))}
            <Fold title="For developers" className="[&>div]:max-w-none [&>div]:pr-0">
              <div data-dev="" className="space-y-[var(--gap)] pt-2">
                {commands.map((c) => (
                  <CodeBlock key={c.title} title={c.title} note={c.note} code={c.code} className="bg-card" />
                ))}
                {children && <div className="max-w-[68ch] space-y-4 text-body text-foreground/80">{children}</div>}
              </div>
            </Fold>
          </Folds>
        </div>
      </div>
      <RunRail from="right" className="rail-bleed max-lg:mt-14" />
    </Band>
  )
}
