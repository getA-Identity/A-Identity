import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, motion, useInView, useReducedMotion } from 'framer-motion'
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  CircleCheck,
  Cpu,
  FileCheck,
  Hand,
  Layers,
  Receipt,
  Search,
  ShieldCheck,
  Send,
} from 'lucide-react'
import { USE_CASES } from '../../lib/usecases'
import { Badge, VerdictBadge } from '../ui/badge'
import { DisplayHeading, Eyebrow, Lede } from '../ui/display'
import { SectionShell, SectionIntro, revealAt } from '../ui/section'

/**
 * Use cases on the landing, in the base.org/agents stance: few cards, each one a plain
 * job title, one line, and a picture of the job happening. The eight long-form stories
 * in lib/usecases.ts had no door from the landing before this; every card here opens one.
 *
 * The picture is a three-row flow that plays itself while the card is on screen: what
 * the agent tries, what A-Identity sees, how it ends. It is an illustration, not a live
 * read, so each one wears an "Example" tag (honest status). Under prefers-reduced-motion
 * the rows hold still, fully drawn.
 *
 * The card copy is written for someone who owns an agent and does not write code; the
 * protocol names stay on the story page behind the card.
 */

type FlowRow = { Icon: typeof Bot; label: string; end: ReactNode }
type Featured = { slug: string; tag: string; title: string; line: string; rows: FlowRow[] }

const mono = (s: string) => <span className="font-mono text-[11px] font-semibold text-foreground/70">{s}</span>

const FEATURED: Featured[] = [
  {
    slug: 'know-your-agent',
    tag: 'Check',
    title: 'Check an agent before it gets paid',
    line: 'Paste an address. Get a clear answer before any money moves.',
    rows: [
      { Icon: Search, label: 'Agent #849980', end: mono('found') },
      { Icon: ShieldCheck, label: 'Owner and wallet proof', end: mono('verified') },
      { Icon: CircleCheck, label: 'Safe to pay', end: <VerdictBadge verdict="ALLOW" /> },
    ],
  },
  {
    slug: 'pay-per-data-call',
    tag: 'Pay per use',
    title: 'Pay for data by the call, no API key',
    line: 'Your agent pays a tenth of a cent per answer, in USDC.',
    rows: [
      { Icon: Bot, label: 'Your agent asks a data feed', end: mono('1 call') },
      { Icon: Receipt, label: 'Price quoted', end: mono('$0.001') },
      { Icon: CircleCheck, label: 'Paid and answered', end: mono('USDC') },
    ],
  },
  {
    slug: 'gpu-hours-rented-by-agent',
    tag: 'Approve',
    title: 'Big spends wait for you',
    line: 'Small payments clear on their own. Anything over your line comes to you first.',
    rows: [
      { Icon: Cpu, label: 'Rent 5 GPU hours', end: mono('$10.00') },
      { Icon: Layers, label: 'Over your auto-approve line', end: <VerdictBadge verdict="WARN" /> },
      { Icon: Hand, label: 'Approved by you', end: mono('1 tap') },
    ],
  },
  {
    slug: 'agent-to-agent-settlement',
    tag: 'Settle',
    title: 'Agents pay agents, with a receipt',
    line: 'A hired agent finishes the job and gets paid. Anyone can check the receipt.',
    rows: [
      { Icon: Send, label: 'Job delivered', end: mono('translation') },
      { Icon: Receipt, label: 'Payment released', end: mono('$2.00') },
      { Icon: FileCheck, label: 'Receipt on Arc', end: mono('public') },
    ],
  },
]

/* The flow plays 1, 2, 3 rows, holds the full picture for three beats, then starts over.
   Each card starts a beat later than the one before it, so the row does not pulse in sync. */
const BEAT_MS = 1000
const CYCLE = 6

function FlowPicture({ rows, offset }: { rows: FlowRow[]; offset: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { amount: 0.4 })
  const reduce = useReducedMotion()
  const [tick, setTick] = useState(-offset)

  useEffect(() => {
    if (reduce || !inView) return
    const id = window.setInterval(() => setTick((t) => t + 1), BEAT_MS)
    return () => window.clearInterval(id)
  }, [inView, reduce])

  const shown = reduce ? rows.length : tick < 0 ? 0 : Math.min(rows.length, (tick % CYCLE) + 1)

  return (
    <div ref={ref} className="relative h-[168px] overflow-hidden rounded-xl border border-border bg-background/60 p-3">
      <span className="absolute right-2.5 top-2.5 font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-foreground/50">
        Example
      </span>
      <ol className="mt-4 flex flex-col gap-2">
        {rows.map((r, i) => (
          <li key={r.label} className="h-[38px]">
            <AnimatePresence initial={false}>
              {i < shown && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.35, ease: 'easeOut' }}
                  className="flex h-full items-center gap-2.5 rounded-lg border border-border bg-card px-2.5 shadow-sm"
                >
                  <r.Icon size={14} className="shrink-0 text-accent" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-foreground/85">{r.label}</span>
                  {r.end}
                </motion.div>
              )}
            </AnimatePresence>
          </li>
        ))}
      </ol>
    </div>
  )
}

export default function UseCaseCards() {
  const featured = new Set(FEATURED.map((f) => f.slug))
  const more = USE_CASES.filter((u) => !featured.has(u.slug))

  return (
    <SectionShell id="use-cases" size="lg">
      <SectionIntro
        eyebrow={<Eyebrow icon={Layers}>Use cases</Eyebrow>}
        heading={
          <DisplayHeading size="section" className="max-w-[18ch]">
            What your agent can do, safely.
          </DisplayHeading>
        }
        lede={<Lede>Four everyday jobs. Each card opens the full story.</Lede>}
      />

      <div className="mt-12 grid gap-5 md:grid-cols-2">
        {FEATURED.map((f, i) => (
          <motion.div key={f.slug} {...revealAt(i)}>
            <Link
              to={`/use-cases/${f.slug}`}
              className="group flex h-full flex-col rounded-2xl border border-border bg-card p-4 transition-all duration-300 hover:-translate-y-1 hover:border-accent/40 hover:shadow-[0_18px_50px_-24px_rgba(115,66,226,0.35)]"
            >
              <FlowPicture rows={f.rows} offset={i} />
              <div className="flex flex-1 flex-col px-1 pb-1 pt-5">
                <span className="text-[11px] font-bold uppercase tracking-widest text-accent">{f.tag}</span>
                <h3
                  className="mt-1.5 text-lg font-bold leading-snug tracking-tight text-foreground"
                  style={{ fontFamily: 'var(--font-heading)' }}
                >
                  {f.title}
                </h3>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-foreground/70">{f.line}</p>
                <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  See how it works
                  <ArrowRight size={15} className="transition-transform duration-300 group-hover:translate-x-1" />
                </span>
              </div>
            </Link>
          </motion.div>
        ))}
      </div>

      {/* The rest of the stories, as quiet links. A story whose rule is not built yet says
          so here too, not only on its own page. */}
      <motion.div {...revealAt(4)} className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
        <span className="font-semibold text-foreground/60">More:</span>
        {more.map((u) => {
          const planned = u.metrics.some((m) => m.value === 'Planned')
          return (
            <Link
              key={u.slug}
              to={`/use-cases/${u.slug}`}
              className="group inline-flex items-center gap-1.5 font-medium text-foreground/80 transition-colors hover:text-foreground"
            >
              {u.title}
              {planned && <Badge variant="neutral">Planned</Badge>}
              <ArrowUpRight size={13} className="text-foreground/50 transition-colors group-hover:text-accent" />
            </Link>
          )
        })}
      </motion.div>
    </SectionShell>
  )
}
