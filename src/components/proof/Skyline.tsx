import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useInView } from 'framer-motion'
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import ChainLogo from '../app/ChainLogo'
import { nth } from '../site/Band'
import { Coin, Rail } from '../site/Rail'
import { Button } from '../ui/button'
import { driven, useReducedMotion } from '../../lib/motion'
import { ago } from '../../lib/format'
import { cn } from '../../lib/utils'
import { type Newest } from './newest'
import { Net, OutLink, Toggle, tapRow } from './parts'
import { marksOf, onRuler, type Tower } from './sky'
import { bought, networkName } from './words'

/**
 * Every network on one rail, as tall as its payments.
 *
 * It is a bar chart that stands on the rail, and it is honest in three ways: the ruler behind it
 * shows that each step up is ten times as many, a network with no payment lies flat instead of
 * disappearing, and one whose log gave no answer is an outlined empty place. The switch takes
 * our own payments away, and what is left standing is what other people paid.
 *
 * It opens on the network where other people have paid most, because that is what a buyer looks
 * for. Press a block and it lights up, the token rolls over to it, and what is behind its height is
 * said under it. The name of a network is a plain link to its page, in the saved page too.
 */
const VIEWS = [
  { id: 'all', label: 'All payments' },
  { id: 'others', label: 'Only from others' },
] as const
export type SkyView = (typeof VIEWS)[number]['id']

const nf = new Intl.NumberFormat('en-US')

/** Whose payments, in a few words under the name. */
function whose(t: Tower): string {
  if (t.state === 'wait') return 'Reading its list'
  if (t.state === 'none') return 'Its list gave no answer'
  if (t.count === 0) return 'No payment yet'
  if (t.external === null) return 'Who paid is not told apart'
  if (t.external === 0) return 'All from us'
  return `${nf.format(t.external)} from others`
}

function said(t: Tower): string {
  if (t.state !== 'ok') return `${networkName(t.name)}: ${whose(t).toLowerCase()}. Show what is behind it.`
  const own = t.external === null ? '' : `, ${nf.format(t.count - t.external)} from our own wallets and ${nf.format(t.external)} from others`
  const cap = t.cappedAt ? `, the newest ${nf.format(t.cappedAt)} its list keeps` : ''
  return `${networkName(t.name)}: ${nf.format(t.count)} ${t.count === 1 ? 'payment' : 'payments'}${cap}${own}. Show what is behind it.`
}

const big = 'block text-title font-semibold tabular-nums xl:text-section xl:leading-none'

function Column({ tower: t, view, top, i, on, onPick }: { tower: Tower; view: SkyView; top: number; i: number; on: boolean; onPick: () => void }) {
  const n = view === 'all' ? t.count : t.external
  const state = t.state !== 'ok' ? t.state : n === null ? 'none' : n === 0 ? 'zero' : 'up'
  const name = <span className="mt-3 block text-body font-semibold leading-tight"><Net name={t.name} /></span>
  return (
    <li>
      <button type="button" aria-pressed={on} data-names aria-label={said(t)} onClick={onPick} className="group sky-shaft">
        {(state === 'wait' || state === 'none') && (
          <span className={cn('sky-over block rounded-t-card border-2 border-b-0 border-dashed border-foreground/40 px-2 text-center text-small leading-tight', state === 'wait' && 'motion-safe:animate-pulse')}>{state === 'wait' ? 'Reading' : 'No answer'}</span>
        )}
        {state === 'zero' && (
          <span className="sky-over block text-center">
            <span className={big}>0</span>
          </span>
        )}
        <span data-state={state} className={cn('sky-block tone block px-2 pt-5 text-center', on ? 'tone-violet' : 'tone-ink group-hover:bg-row')} style={{ ...nth(i), ['--t' as string]: state === 'up' ? onRuler(n ?? 0, top) : 0 }}>
          {state === 'up' && (
            <>
              <span className={big}>
                {t.partial && '> '}
                {nf.format(n ?? 0)}
              </span>
              <span className="mt-1.5 block text-small leading-tight opacity-85">{n === 1 ? 'payment' : 'payments'}</span>
            </>
          )}
        </span>
      </button>
      <div className="mt-10 px-1 text-center">
        {t.page ? (
          <Link to={`/proof/${t.page}`} className="group block rounded-card underline decoration-transparent decoration-1 underline-offset-4 transition-colors duration-150 hover:decoration-current focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
            <ChainLogo id={t.chain} size={44} className="mx-auto" />
            {name}
          </Link>
        ) : (
          <>
            <ChainLogo id={t.chain} size={44} className="mx-auto" />
            {name}
          </>
        )}
        <span className="mt-1 block text-small leading-snug text-foreground/75">{whose(t)}</span>
        {t.cappedAt && <span className="block text-small leading-snug text-foreground/75">newest {nf.format(t.cappedAt)} kept</span>}
      </div>
    </li>
  )
}

/** One number behind a height. What the log does not tell apart is said in words. */
function Part({ value, children }: { value: string; children: ReactNode }) {
  return (
    <div>
      <dt className="sr-only">{children}</dt>
      <dd>
        <span className="block text-title font-semibold tabular-nums sm:text-section sm:leading-none">{value}</span>
        <span aria-hidden="true" className="mt-2.5 block text-small leading-snug opacity-85">
          {children}
        </span>
      </dd>
    </div>
  )
}

/** What is behind the block that is lit. */
function Behind({ tower: t, newest, asked, who }: { tower: Tower; newest?: Newest; asked: boolean; who: (n: Newest) => string }) {
  const ok = t.state === 'ok'
  const none = t.state === 'none' ? 'No answer' : '...'
  const others = ok ? (t.external === null ? 'Not told apart' : nf.format(t.external)) : none
  const own = ok ? (t.external === null ? 'Not told apart' : nf.format(t.count - t.external)) : none
  return (
    <div aria-live="polite" className="tone tone-violet mt-[var(--head)] rounded-panel p-6 sm:p-8">
      <div key={t.chain} className="receipt grid gap-x-[var(--gap)] gap-y-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:items-center">
        <div className="flex items-center gap-4">
          <ChainLogo id={t.chain} size={44} />
          <div>
            <p className="text-title font-semibold"><Net name={t.name} /></p>
            {(t.cappedAt || t.count === 0) && <p className="text-small opacity-85">{t.cappedAt ? `The newest ${nf.format(t.cappedAt)} its list keeps` : whose(t)}</p>}
          </div>
        </div>
        <dl className="grid grid-cols-3 gap-x-4 lg:gap-x-[var(--gap)]">
          <Part value={ok ? `${t.partial ? '> ' : ''}${nf.format(t.count)}` : none}>{t.count === 1 ? 'payment' : 'payments'}</Part>
          <Part value={own}>from our own wallets</Part>
          <Part value={others}>from other people</Part>
        </dl>
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 border-t border-border pt-6 lg:col-span-2">
          <p className="text-body">
            {newest ? (
              <>
                Newest: {newest.amount} for {bought(newest.tool)}, {ago(newest.ts)}, {who(newest).toLowerCase()}.{' '}
                {newest.href && (
                  <OutLink href={newest.href} mono={false} className={tapRow}>
                    Open its receipt
                  </OutLink>
                )}
              </>
            ) : t.state === 'none' ? (
              'Its list gave no answer just now, which is not a zero. This page asks again every minute.'
            ) : ok && t.count === 0 ? (
              'Nobody has paid on this network yet.'
            ) : asked ? (
              'Its newest payment could not be read just now. This page asks again every minute.'
            ) : (
              'Its newest payment is read live. One moment.'
            )}
          </p>
          {t.page && (
            <Button asChild>
              <Link to={`/proof/${t.page}`}>
                <span>See the payments on <Net name={t.name} /></span> <ArrowRight size={17} aria-hidden="true" />
              </Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

export default function Skyline({ towers, view, onView, title, text, newest, asked, who }: { towers: readonly Tower[]; view: SkyView; onView: (view: SkyView) => void; title: ReactNode; text: ReactNode; newest: readonly Newest[]; /** Every list has answered or failed, so nothing more is on its way. */ asked: boolean; who: (n: Newest) => string }) {
  const top = Math.max(1, ...towers.map((t) => t.count))
  const [picked, setPicked] = useState<Tower['chain'] | null>(null)
  // Known once every list has answered. Until then the first block is the lit one, as in the saved page.
  const most = asked ? towers.reduce<Tower | null>((best, t) => (t.state === 'ok' && (t.external ?? 0) > (best?.external ?? 0) ? t : best), null) : null
  const at = Math.max(0, towers.findIndex((t) => t.chain === (picked ?? most?.chain)))
  const lit = towers[at]

  // The blocks come up from the rail one after another when the visitor reaches them. They go
  // down only while they are out of sight, and never in the saved page.
  const place = useRef<HTMLDivElement>(null)
  const seen = useInView(place, { once: true, amount: 0.35 })
  const reduced = useReducedMotion() ?? false
  const [low, setLow] = useState(false)
  useEffect(() => {
    if (reduced || driven()) return
    const r = place.current?.getBoundingClientRect()
    if (r && r.top > window.innerHeight * 0.8) setLow(true)
  }, [reduced])

  return (
    <div>
      <div className="grid-12 items-end !gap-y-7">
        <div className="lg:col-span-8">
          {title}
          {text}
        </div>
        <div className="lg:col-span-4 lg:justify-self-end">
          <Toggle label="Which payments the blocks show" value={view} options={VIEWS} onChange={onView} />
        </div>
      </div>

      <div ref={place} data-low={(low && !seen) || undefined} className="sky mt-10" style={{ ['--n' as string]: towers.length, ['--at' as string]: at } as CSSProperties}>
        <div aria-hidden="true" className="absolute inset-x-0 top-0 h-[var(--sky-h)]">
          {marksOf(top).map((n) => (
            <span key={n} className="sky-line" style={{ ['--at' as string]: onRuler(n, top) }}>
              <span className="absolute bottom-1 right-0 hidden text-tiny text-foreground/75 sm:block">{nf.format(n)}</span>
            </span>
          ))}
        </div>
        <div className="sky-rail">
          <Rail height={20} />
        </div>
        <div className="sky-row no-scrollbar">
          <div className="sky-track">
            <ul aria-label="Payments by network" className="sky-places">
              {towers.map((t, i) => (
                <Column key={t.chain} tower={t} view={view} top={top} i={i} on={i === at} onPick={() => setPicked(t.chain)} />
              ))}
            </ul>
            <span aria-hidden="true" className="sky-token">
              <span>
                <Coin size={60} className="h-full w-full" />
              </span>
            </span>
          </div>
        </div>
      </div>

      {lit && <Behind tower={lit} newest={newest.find((n) => n.chain === lit.chain)} asked={asked} who={who} />}

      <p className="mt-6 max-w-[68ch] text-small text-foreground/80">
        <span aria-live="polite">{view === 'all' ? 'The payments we made ourselves are in here too.' : 'Our own payments are taken away. A flat block is a real zero.'}</span> Each dashed line is ten times the one under it, and a single payment is the shortest block. Zero lies flat. A dashed outline means a list gave no answer, which is not a zero.
      </p>
    </div>
  )
}
