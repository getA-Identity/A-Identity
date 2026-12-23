import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import ChainLogo from '../app/ChainLogo'
import { Rail } from '../site/Rail'
import { cn } from '../../lib/utils'
import { marksOf, onRuler, type Tower } from './sky'

/**
 * Every network on one rail, as tall as its payments.
 *
 * It is a bar chart that stands on the rail, and it is honest in three ways: the ruler behind it
 * shows that each step up is ten times as many, a network with no payment lies flat instead of
 * disappearing, and one whose log gave no answer is an outlined empty place. The switch takes
 * our own payments away, and what is left standing is what other people paid.
 */
const VIEWS = [
  { id: 'all', label: 'All payments' },
  { id: 'others', label: 'Only from others' },
] as const
export type SkyView = (typeof VIEWS)[number]['id']

const nf = new Intl.NumberFormat('en-US')

/** Whose payments, in a few words under the name. */
function whose(t: Tower): string {
  if (t.state === 'wait') return 'Reading the log'
  if (t.state === 'none') return 'No answer from the log'
  if (t.count === 0) return 'None settled yet'
  if (t.external === null) return 'Payers not told apart'
  if (t.external === 0) return 'All from us'
  return `${nf.format(t.external)} from others`
}

function said(t: Tower): string {
  const page = t.page ? '. Open its page.' : '.'
  if (t.state !== 'ok') return `${t.name}: ${whose(t).toLowerCase()}${page}`
  const own = t.external === null ? '' : `, ${nf.format(t.count - t.external)} from our own wallets and ${nf.format(t.external)} from others`
  const cap = t.cappedAt ? `, the newest ${nf.format(t.cappedAt)} its log keeps` : ''
  return `${t.name}: ${nf.format(t.count)} ${t.count === 1 ? 'payment' : 'payments'} settled${cap}${own}${page}`
}

function Column({ tower: t, view, top, i }: { tower: Tower; view: SkyView; top: number; i: number }) {
  const n = view === 'all' ? t.count : t.external
  const state = t.state !== 'ok' ? t.state : n === null ? 'none' : n === 0 ? 'zero' : 'up'
  const inner = (
    <>
      <span className="sky-shaft block">
        {(state === 'wait' || state === 'none') && (
          <span className={cn('sky-over grid h-[var(--sky-base)] place-items-center rounded-t-[22px] border-2 border-b-0 border-dashed border-foreground/35 px-2 text-center text-[15px] leading-tight text-foreground/75', state === 'wait' && 'motion-safe:animate-pulse')}>
            {state === 'wait' ? 'Reading' : 'No answer'}
          </span>
        )}
        {state === 'zero' && <span className="sky-over pb-5 text-center text-[clamp(1.625rem,1.1rem+1.5vw,2.625rem)] font-semibold leading-none tracking-[-0.04em]">0</span>}
        <span
          data-state={state}
          className="sky-block block bg-ink px-2 pt-5 text-center text-cream group-hover:bg-[#213549] dark:bg-block dark:group-hover:bg-[#24384b]"
          style={{ ['--t' as string]: state === 'up' ? onRuler(n ?? 0, top) : 0, ['--i' as string]: i }}
        >
          {state === 'up' && (
            <>
              <span className="block text-[clamp(1.625rem,1.1rem+1.5vw,2.625rem)] font-semibold leading-none tracking-[-0.045em]">
                {t.partial && '> '}
                {nf.format(n ?? 0)}
              </span>
              <span className="mt-1.5 block text-[15px] leading-tight text-cream/80">{n === 1 ? 'payment' : 'payments'}</span>
            </>
          )}
        </span>
      </span>
      <span className="mt-9 flex flex-col items-center px-1 text-center">
        <ChainLogo id={t.chain} size={44} />
        <span className="mt-2.5 text-[17px] font-semibold leading-tight tracking-[-0.012em] underline decoration-transparent decoration-1 underline-offset-4 transition-colors duration-150 group-hover:decoration-current">{t.name}</span>
        <span className="mt-1 text-[15px] leading-snug text-foreground/75">{whose(t)}</span>
        {t.cappedAt && <span className="text-[15px] leading-snug text-foreground/75">newest {nf.format(t.cappedAt)} kept</span>}
      </span>
    </>
  )
  return (
    <li>
      {t.page ? (
        <Link to={`/proof/${t.page}`} aria-label={said(t)} className="group block rounded-[22px] pb-3 focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring">
          {inner}
        </Link>
      ) : (
        <div className="group block pb-3">{inner}</div>
      )}
    </li>
  )
}

export default function Skyline({ towers, view, onView, title, text }: { towers: readonly Tower[]; view: SkyView; onView: (view: SkyView) => void; title: ReactNode; text: ReactNode }) {
  const top = Math.max(1, ...towers.map((t) => t.count))
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-7">
        <div>
          {title}
          {text}
        </div>
        <div>
          <div role="group" aria-label="Which payments the blocks show" className="inline-flex rounded-full bg-foreground/[0.07] p-1">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                aria-pressed={view === v.id}
                onClick={() => onView(v.id)}
                className={cn(
                  'min-h-11 rounded-full px-4 text-[15px] font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:px-5',
                  view === v.id ? 'bg-foreground text-background' : 'text-foreground/80 hover:text-foreground',
                )}
              >
                {v.label}
              </button>
            ))}
          </div>
          <p aria-live="polite" className="mt-3 text-[15px] leading-snug text-foreground/75 lg:text-right">
            {view === 'all' ? 'The payments we made ourselves are in here too.' : 'Ours are taken away. A flat block is a real zero.'}
          </p>
        </div>
      </div>

      <div className="sky mt-8">
        <div aria-hidden="true" className="absolute inset-x-0 top-0 h-[var(--sky-h)]">
          {marksOf(top).map((n) => (
            <span key={n} className="sky-line" style={{ ['--at' as string]: onRuler(n, top) }}>
              <span className="absolute bottom-1 right-0 hidden bg-background pl-2 sm:block text-sm text-foreground/75">{nf.format(n)}</span>
            </span>
          ))}
        </div>
        <div className="sky-rail">
          <Rail height={20} />
        </div>
        <ul aria-label="Settled payments by network" className="sky-row no-scrollbar -mx-5 px-5 sm:-mx-8 sm:px-8 lg:mx-0 lg:px-0">
          {towers.map((t, i) => (
            <Column key={t.chain} tower={t} view={view} top={top} i={i} />
          ))}
        </ul>
      </div>
      <p className="mt-6 max-w-[62ch] text-[15px] leading-relaxed text-foreground/75">
        How the height works: each dashed line is ten times the one under it, and a single payment is the shortest block. Zero lies flat. A dashed outline means the log gave no answer, which is not a zero.
      </p>
    </div>
  )
}
