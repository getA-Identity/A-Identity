/**
 * The way to another vault: one line of buttons, and behind it the list and the address box.
 *
 * Reading the vault on screen is what the page is for, so the list stays closed while there is one,
 * and opens by itself when there is nothing to read or the link named something the page refused.
 * A page that has nothing of the visitor's to open begins with `start` instead: what a vault does for
 * them, with the same two buttons, and the list behind the first one.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { StandingObject } from '../../site/ObjectPicture'
import { Rail } from '../../site/Rail'
import { Button } from '../../ui/button'
import { Panel } from '../../ui/panel'

export function Chooser({
  current,
  mustChoose,
  aside,
  action,
  start,
  children,
}: {
  /** The vault on screen. When it changes, the choice is made and the list closes. */
  current: string | null
  mustChoose: boolean
  /** A short fact beside the button: what is still loading, what could not be. */
  aside?: ReactNode
  action?: ReactNode
  /** With no vault on screen: what one is good for, said before anything is asked. */
  start?: { title: ReactNode; about: ReactNode }
  children: ReactNode
}) {
  const [choice, setChoice] = useState<boolean | null>(null)
  const open = choice ?? mustChoose
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const body = useRef<HTMLDivElement>(null)

  // The row someone pressed goes away with the list, so the focus moves to what opens it again.
  const last = useRef(current)
  useEffect(() => {
    if (last.current === current) return
    last.current = current
    if (body.current?.contains(document.activeElement)) button.current?.focus({ preventScroll: true })
    setChoice(null)
  }, [current])

  const buttons = (
    <>
      <Button ref={button} variant="secondary" aria-expanded={open} aria-controls={id} onClick={() => setChoice(!open)}>
        {current && !mustChoose ? 'Read another vault' : 'Choose a vault to read'}
        <ChevronDown size={17} aria-hidden="true" className={cn('transition-transform duration-200 motion-reduce:transition-none', open && 'rotate-180')} />
      </Button>
      {action}
    </>
  )

  return (
    <section aria-label="Pick a vault">
      {start ? (
        <Panel tone="ink" padding="none" className="overflow-hidden">
          <div className="grid gap-x-[var(--gap)] gap-y-8 lg:grid-cols-12">
            <div className="relative z-10 min-w-0 px-6 pt-7 sm:px-8 sm:pt-10 lg:col-span-7 lg:pb-10">
              <h2 className="max-w-[18ch] text-section font-semibold [text-wrap:balance]">{start.title}</h2>
              <p className="mt-4 max-w-[48ch] text-body text-foreground/85">{start.about}</p>
              <div className="mt-7 flex flex-wrap items-center gap-3">{buttons}</div>
              {aside && <p className="mt-5 max-w-[52ch] text-small leading-snug text-foreground/75">{aside}</p>}
            </div>
            <div className="mx-auto w-full max-w-[420px] self-end px-6 lg:col-span-5 lg:max-w-none lg:pl-0 lg:pr-8">
              <StandingObject name="safe" size={0.8} eager decorative sizes="(min-width: 1024px) 640px, 120vw" />
            </div>
          </div>
          <Rail height={16} />
        </Panel>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {buttons}
          {aside && <p className="basis-full text-small leading-snug text-foreground/75 xl:basis-0 xl:grow">{aside}</p>}
        </div>
      )}
      <Panel ref={body} id={id} hidden={!open} className="mt-4">
        {children}
      </Panel>
    </section>
  )
}

/** One network's vaults. Which money it is stands in words beside the name, on every group and again on the vault. */
export function VaultGroup({ name, money, children }: { name: string; money: ReactNode; children: ReactNode }) {
  return (
    <div className="mt-9 first-of-type:mt-0">
      <h3 className="flex flex-wrap items-center gap-2.5 text-sub font-semibold">
        {name}
        {money}
      </h3>
      <ul className="mt-2 divide-y divide-border">{children}</ul>
    </div>
  )
}

export function VaultRow({
  active,
  name,
  tag,
  address,
  about,
  aside,
  onPick,
}: {
  active: boolean
  name: ReactNode
  tag?: ReactNode
  address: string
  /** What has to be read before this one is picked. */
  about?: ReactNode
  /** One short fact, at the end of the line. */
  aside?: ReactNode
  onPick: () => void
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onPick}
        aria-current={active ? 'true' : undefined}
        className="-mx-3 grid w-[calc(100%+24px)] grid-cols-[10px_minmax(0,1fr)] gap-x-4 rounded-card px-3 py-4 text-left transition-colors duration-150 hover:bg-foreground/[0.05] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span aria-hidden="true" className={cn('mt-[9px] h-2.5 w-2.5 rounded-full border-2', active ? 'border-accent bg-accent' : 'border-foreground/35')} />
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-body font-medium">{name}</span>
            <span className="font-mono text-small text-foreground/75">{address}</span>
            {tag}
            {active && <span className="text-small font-medium text-foreground/75">On screen now</span>}
            {aside && <span className="basis-full text-small text-foreground/75 xl:ml-auto xl:basis-auto">{aside}</span>}
          </span>
          {about && <span className="mt-1 block max-w-[78ch] text-small text-foreground/75">{about}</span>}
        </span>
      </button>
    </li>
  )
}
