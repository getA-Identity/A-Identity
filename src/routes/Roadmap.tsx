import { useMemo, useRef, useState } from 'react'
import SiteHeader from '../components/site/SiteHeader'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import PageStage from '../components/site/PageStage'
import { Fold, Folds } from '../components/site/Fold'
import { SectionShell } from '../components/ui/section'
import { DisplayHeading } from '../components/ui/display'
import { Road, type RoadStop } from '../components/roadmap/Road'
import { RoadSkyline } from '../components/roadmap/RoadSkyline'
import { ChainList, EvidenceLink } from '../components/roadmap/RoadItem'
import { RoadmapFilters } from '../components/roadmap/RoadmapFilters'
import { CHAIN_STATUS_LABEL, CHAIN_STATUS_ORDER, type StatusFilter, type TrackFilter } from '../components/roadmap/roadmap-ui'
import { CHAINS } from '../lib/chains'
import {
  ROADMAP_INFLUENCE,
  ROADMAP_ITEMS,
  ROADMAP_PRINCIPLES,
  ROADMAP_REPO,
  ROADMAP_STATUSES,
  ROADMAP_TRACKS,
  ROADMAP_UPDATED,
  countByStatus,
  trackMeta,
  type RoadmapStatus,
  type RoadmapTrackId,
} from '../lib/roadmap'
import { usePageMeta } from '../lib/head'
import '../styles/reading.css'

/**
 * /roadmap: what shipped, with the day and the evidence; what is underway; the program
 * milestones we signed, with their due dates; and what comes next, undated on purpose.
 * The data is lib/roadmap.ts, which also generates the ROADMAP.md on GitHub, so the two
 * cannot drift. Counts and chain statuses are derived at render time, never typed.
 */
const ROADMAP_MD: { label: string; href: string } = { label: 'ROADMAP.md on GitHub', href: `${ROADMAP_REPO}/blob/main/ROADMAP.md` }

/** What lies ahead, the furthest first, so that the road runs down to today. */
const AHEAD: readonly { status: RoadmapStatus; heading: string; lede: string }[] = [
  {
    status: 'later',
    heading: 'Later',
    lede: 'Direction, not schedule. Known and wanted, not dated. An item moves closer to today when the work ahead of it lands, not when a calendar says so.',
  },
  {
    status: 'next',
    heading: 'Next',
    lede: 'What follows, in order. Ordered and undated: the sequence is the commitment, a date would be a guess dressed as one.',
  },
  {
    status: 'committed',
    heading: 'Committed',
    lede: 'The dates we owe. Program milestones with the due dates in the agreement. These are the only dates on this page for work that is not marked shipped, and the progress against them is read from the settlement logs and published on the Arc proof page rather than promised here.',
  },
]

export default function Roadmap() {
  usePageMeta({
    title: 'Roadmap | A-Identity',
    description:
      'What A-Identity shipped, with dates and evidence; what is underway; the program milestones we committed to; and what comes next, undated on purpose. One data file renders this page and the ROADMAP.md on GitHub.',
    canonical: 'https://a-identity.xyz/roadmap',
  })

  const [status, setStatus] = useState<StatusFilter>('all')
  const [track, setTrack] = useState<TrackFilter>('all')
  const list = useRef<HTMLDivElement>(null)

  const statusCounts = useMemo(() => countByStatus(ROADMAP_ITEMS), [])
  const trackCounts = useMemo(() => {
    const counts = Object.fromEntries(ROADMAP_TRACKS.map((t) => [t.id, 0])) as Record<RoadmapTrackId, number>
    for (const item of ROADMAP_ITEMS) counts[item.track] += 1
    return counts
  }, [])

  const inTrack = useMemo(() => ROADMAP_ITEMS.filter((i) => track === 'all' || i.track === track), [track])
  const visible = inTrack.filter((i) => status === 'all' || i.status === status).length
  const shows = (s: RoadmapStatus) => status === 'all' || status === s
  const of = (s: RoadmapStatus) => inTrack.filter((i) => i.status === s)
  const nothing = (s: RoadmapStatus) => `Nothing ${track === 'all' ? '' : `in ${trackMeta(track).label} `}here${s === 'shipped' ? ' yet' : ''}. Pick another part of the product, or show everything.`

  const ahead: RoadStop[] = AHEAD.filter((s) => shows(s.status)).map((s) => ({
    ...s,
    id: s.status,
    items: of(s.status),
    extra:
      s.status === 'committed' ? (
        <div className="mt-2 flex flex-wrap gap-x-6">
          <EvidenceLink link={{ label: 'Live progress on the Arc proof page', href: '/proof/arc' }} />
          <EvidenceLink link={{ label: 'The computed report', href: '/api/arc/season' }} />
        </div>
      ) : undefined,
  }))

  const pick = (s: StatusFilter) => {
    setStatus(s)
    list.current?.scrollIntoView({ block: 'start' })
  }

  return (
    <ThemeScope className="min-h-screen">
      <SiteHeader />
      <main>
        <PageStage
          title="Shipped with receipts. The rest in order."
          lede="Every shipped item carries the day it landed and a place to check it. Nothing further out gets a date it might not keep."
        >
          <div className="-mb-12 sm:-mb-16">
            <RoadSkyline counts={statusCounts} status={status} onPick={pick} />
          </div>
        </PageStage>

        <SectionShell size="tight" className="overflow-visible overflow-x-clip pt-4 sm:pt-8">
          <div ref={list} className="scroll-mt-24">
            <RoadmapFilters
              status={status}
              track={track}
              onTrack={setTrack}
              onReset={() => {
                setStatus('all')
                setTrack('all')
              }}
              trackCounts={trackCounts}
              total={ROADMAP_ITEMS.length}
              visible={visible}
            />
          </div>

          <div className="mt-10 sm:mt-12">
            <Road
              ahead={ahead}
              now={{
                lede: shows('in-progress') ? (
                  <>
                    Underway now. Work in flight, with what is already done inside it stated as done. No completion dates, on purpose. Last updated <time dateTime={ROADMAP_UPDATED}>{ROADMAP_UPDATED}</time>.
                  </>
                ) : (
                  <>
                    Last updated <time dateTime={ROADMAP_UPDATED}>{ROADMAP_UPDATED}</time>.
                  </>
                ),
                items: shows('in-progress') ? of('in-progress') : null,
                empty: nothing('in-progress'),
              }}
              shipped={
                shows('shipped')
                  ? {
                      status: 'shipped',
                      id: 'shipped',
                      heading: 'Shipped',
                      lede: 'Landed, dated, and checkable. Newest first. Every item names the day it landed and a place to check it: a proof page, a live API answer, a docs page or a file in the repository.',
                      items: of('shipped'),
                    }
                  : null
              }
              track={nothing}
              open={track !== 'all'}
            />
          </div>
        </SectionShell>

        <SectionShell>
          <div className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)]">
            <div>
              <DisplayHeading>How this list works.</DisplayHeading>
              <p className="mt-4 max-w-[34ch] text-[17px] leading-relaxed text-foreground/75">One data file makes this page and the document on GitHub.</p>
            </div>
            <Folds>
              <Fold id="influence" title="How to move something up this list" open>
                <p>
                  Name the chain, the rail and the evidence you expect. An issue that says what it would take to call something shipped is the fastest way to move it up this page. A chain lands as a registry entry plus at most one adapter, never as scattered special cases; CONTRIBUTING.md carries the rule.
                </p>
                <div className="mt-2 flex flex-wrap gap-x-6">
                  {ROADMAP_INFLUENCE.map((l) => (
                    <EvidenceLink key={l.href} link={l} />
                  ))}
                </div>
              </Fold>
              <Fold title="The rules this page keeps">
                <ul className="space-y-3">
                  {ROADMAP_PRINCIPLES.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
                <p className="mt-3">Generated from the same data as this page. If the two ever disagree, the build fails.</p>
                <EvidenceLink link={ROADMAP_MD} />
              </Fold>
              <Fold title="What each status means">
                <dl className="space-y-3">
                  {ROADMAP_STATUSES.map((s) => (
                    <div key={s.id} className="grid gap-x-6 sm:grid-cols-[7.5rem_1fr]">
                      <dt className="font-medium text-foreground">{s.label}</dt>
                      <dd>{s.rule}</dd>
                    </div>
                  ))}
                </dl>
              </Fold>
              <Chains />
            </Folds>
          </div>
        </SectionShell>
      </main>
      <SiteFooter call={{ title: 'Tell us what is missing.', to: '/contact', label: 'Talk to us', second: { href: `${ROADMAP_REPO}/issues`, label: 'Open a GitHub issue', external: true } }} />
    </ThemeScope>
  )
}

/** Every chain by its status in the generated registry mirror. */
function Chains() {
  const groups = CHAIN_STATUS_ORDER.map((status) => ({ status, chains: CHAINS.filter((c) => c.status === status) })).filter((g) => g.chains.length > 0)
  return (
    <Fold title="Which chains are live" aside={groups.map((g) => `${g.chains.length} ${CHAIN_STATUS_LABEL[g.status].toLowerCase()}`).join(', ')}>
      <dl className="space-y-4">
        {groups.map((g) => (
          <div key={g.status} className="grid gap-x-6 gap-y-2 sm:grid-cols-[7.5rem_1fr]">
            <dt className="font-medium text-foreground">{CHAIN_STATUS_LABEL[g.status]}</dt>
            <dd>
              <ChainList chains={g.chains} label={`${CHAIN_STATUS_LABEL[g.status]} chains`} />
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-4">Read from the chain registry at render time. A chain is live only after our own agent is minted and our own rail has settled on it.</p>
    </Fold>
  )
}
