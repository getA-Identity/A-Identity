import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import PageHeader from '../components/PageHeader'
import { CaptionedLink, ReadinessChip } from '../components/proof/ReadinessParts'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import { DisplayHeading, Eyebrow, Lede } from '../components/ui/display'
import { SectionIntro, SectionShell } from '../components/ui/section'
import { useHashScroll } from '../hooks/useHashScroll'
import { usePageMeta } from '../lib/head'
import {
  LAST_REVIEWED,
  READINESS_ITEMS,
  itemStatus,
  readinessCounts,
  type ReadinessItem,
  type ReadinessResult,
} from '../lib/stellar-readiness'

/**
 * /stellar/readiness: the Mainnet Readiness Checklist of SOW 3, deliverable D3.
 *
 * The page renders src/lib/stellar-readiness.ts and adds no claim of its own: every status, link
 * and note comes from that file, and a test holds the file to "done only with a link to the
 * result". Nothing here is fetched, so the page reads the same with our backend down, and it
 * needs no wallet and no sign-in.
 */

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/** '2026-12-24' as '24 December 2026', without a Date, so no time zone can move the day. */
function longDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]} ${y}`
}

function ResultRow({ result }: { result: ReadinessResult }) {
  const done = result.status === 'done'
  return (
    <li id={result.id} className="scroll-mt-24 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <h3 className="min-w-0 flex-1 text-sm font-semibold leading-snug text-foreground">{result.title}</h3>
        <ReadinessChip status={result.status} />
      </div>
      {result.evidence.length > 0 && (
        <div className="mt-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-foreground/50">
            {done ? 'Evidence' : 'Where the result will be, not evidence yet'}
          </p>
          <div className="mt-1.5 flex flex-col gap-2">
            {result.evidence.map((link) => (
              <CaptionedLink key={link.href + link.label} link={link} />
            ))}
          </div>
        </div>
      )}
      <p className="mt-2 text-xs leading-relaxed text-foreground/65">{result.note}</p>
    </li>
  )
}

function ItemRow({ item }: { item: ReadinessItem }) {
  return (
    <section aria-labelledby={item.id} className="bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <h2 id={item.id} className="scroll-mt-24 text-lg font-bold tracking-tight text-foreground">
          <span className="mr-2 font-mono text-sm font-semibold text-foreground/50">{item.n}</span>
          {item.title}
        </h2>
        <ReadinessChip status={itemStatus(item)} />
      </div>
      <p className="mt-1 max-w-[75ch] text-sm leading-relaxed text-foreground/65">{item.description}</p>
      <ul className="mt-4 divide-y divide-border border-t border-border pt-4">
        {item.results.map((r) => (
          <ResultRow key={r.id} result={r} />
        ))}
      </ul>
    </section>
  )
}

export default function StellarReadiness() {
  usePageMeta({
    title: 'Stellar Mainnet Readiness Checklist | A-Identity',
    description:
      'Every gap between a deployed vault and a launch on Stellar mainnet, one row per item: done with a link to the result, in progress with what is missing, and the external audit open with its plan.',
    canonical: 'https://a-identity.xyz/stellar/readiness',
  })

  // A report or the proof page links to a row by its id.
  useHashScroll()

  const counts = readinessCounts()
  const reviewed = longDate(LAST_REVIEWED)

  return (
    <ThemeScope surface="background" className="w-full" style={{ fontFamily: 'var(--font-body)' }}>
      <PageHeader />

      <main>
        <SectionShell size="lg">
          <SectionIntro
            eyebrow={<Eyebrow>Stellar mainnet</Eyebrow>}
            heading={
              <DisplayHeading size="display" className="max-w-[16ch]">
                Mainnet Readiness Checklist
              </DisplayHeading>
            }
            lede={
              <Lede>
                What stands between a vault deployed on Stellar mainnet and a launch a customer can trust with money. A
                row is marked done only when its link opens the result.
              </Lede>
            }
          />

          {/* The summary: honest counts, per item. An item is done only when every result in it is. */}
          <div className="mt-10 grid gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-3">
            <div className="bg-card p-5">
              <div className="text-3xl font-bold tabular-nums tracking-tight text-foreground">{counts.items.done}</div>
              <div className="mt-1 text-sm text-foreground/60">of {counts.items.total} items done</div>
            </div>
            <div className="bg-card p-5">
              <div className="text-3xl font-bold tabular-nums tracking-tight text-foreground">
                {counts.items.inProgress}
              </div>
              <div className="mt-1 text-sm text-foreground/60">in progress</div>
            </div>
            <div className="bg-card p-5">
              <div className="text-3xl font-bold tabular-nums tracking-tight text-foreground">{counts.items.open}</div>
              <div className="mt-1 text-sm text-foreground/60">open, the external audit among them</div>
            </div>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-foreground/60">
            An item is done only when every result it names is done. Counted by result: {counts.results.done} of{' '}
            {counts.results.total} done, {counts.results.inProgress} in progress, {counts.results.open} open. Last
            reviewed {reviewed}.
          </p>

          {/* How to read a row, before the rows. */}
          <div className="mt-8 rounded-2xl border border-border bg-card p-5 sm:p-6">
            <h2 className="text-sm font-semibold text-foreground">How to read this page</h2>
            <dl className="mt-3 grid gap-3 sm:grid-cols-3">
              <div>
                <dt>
                  <ReadinessChip status="done" />
                </dt>
                <dd className="mt-1.5 text-xs leading-relaxed text-foreground/65">
                  The result exists, and the link opens it: a transaction, a live endpoint, a file. A plan is never
                  evidence.
                </dd>
              </div>
              <div>
                <dt>
                  <ReadinessChip status="in-progress" />
                </dt>
                <dd className="mt-1.5 text-xs leading-relaxed text-foreground/65">
                  The file, page or workflow that will carry the result is part of this release. The link shows where,
                  and the row says what is missing.
                </dd>
              </div>
              <div>
                <dt>
                  <ReadinessChip status="open" />
                </dt>
                <dd className="mt-1.5 text-xs leading-relaxed text-foreground/65">
                  No result yet, and getting one needs a step outside the code: a mainnet transaction signed by a key
                  holder, or another party.
                </dd>
              </div>
            </dl>
            <p className="mt-4 text-xs leading-relaxed text-foreground/60">
              Every evidence link opens in a new tab, without an account or a wallet, and carries one line that says what you
              should see. The contract has had no third-party audit; that is the last row.{' '}
              <Link to="/proof/stellar" className="inline-flex items-center gap-1 font-semibold text-accent hover:underline">
                Payments and vault state on the proof page <ArrowUpRight size={12} className="shrink-0" />
              </Link>
            </p>
          </div>

          <div className="mt-8 grid gap-px overflow-hidden rounded-2xl border border-border bg-border">
            {READINESS_ITEMS.map((item) => (
              <ItemRow key={item.id} item={item} />
            ))}
          </div>

          <p className="mt-6 text-sm text-foreground/60">Last reviewed {reviewed}.</p>
        </SectionShell>
      </main>

      <SiteFooter />
    </ThemeScope>
  )
}
