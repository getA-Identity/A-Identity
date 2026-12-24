import { useMemo, useRef, useState } from 'react'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import PageStage from '../components/site/PageStage'
import { Fold, Folds } from '../components/site/Fold'
import { Band, BandHead, Split } from '../components/site/Band'
import { Skyline } from '../components/company/Skyline'
import { Filters, Items, Months, Stretch } from '../components/company/RoadList'
import { ChainList, EvidenceLink } from '../components/roadmap/RoadItem'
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
import '../styles/company.css'

/**
 * /roadmap: what shipped, with the day and the evidence; what is underway; the program
 * milestones we signed, with their due dates; and what comes next, undated on purpose.
 * The data is lib/roadmap.ts, which also generates the ROADMAP.md on GitHub, so the two
 * cannot drift. Counts and chain statuses are derived at render time, never typed.
 */
const ROADMAP_MD: { label: string; href: string } = { label: 'ROADMAP.md on GitHub', href: `${ROADMAP_REPO}/blob/main/ROADMAP.md` }

/** What lies ahead of the work in hand, the nearest first, each further from certain. */
const AHEAD: readonly { status: RoadmapStatus; heading: string; lede: string }[] = [
  {
    status: 'next',
    heading: 'Next',
    lede: 'What follows, in order. Ordered and undated: the sequence is the commitment, a date would be a guess dressed as one.',
  },
  {
    status: 'later',
    heading: 'Later',
    lede: 'Direction, not schedule. Known and wanted, not dated. An item moves closer to today when the work ahead of it lands, not when a calendar says so.',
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

  const ahead = AHEAD.filter((s) => shows(s.status))

  const pick = (s: StatusFilter) => {
    setStatus(s)
    // The answer is under the blocks. The page only moves when it is out of sight.
    const top = list.current?.getBoundingClientRect().top ?? 0
    if (top > window.innerHeight * 0.7) list.current?.scrollIntoView({ block: 'center' })
  }

  return (
    <ThemeScope className="min-h-screen">
      <main>
        <PageStage
          tone="sand"
          title={
            <>
              <span className="block">Shipped with receipts.</span> <span className="block">The rest in order.</span>
            </>
          }
          lede="Every shipped item carries the day it landed and a place to check it. Nothing further out gets a date it might not keep."
          prop={{ object: 'record' }}
        />

        <Band tone="white" stand>
          <BandHead title="Done, now and next." lede="Press a block to see only that part." className="!mb-0" />
          <Skyline counts={statusCounts} status={status} onPick={pick} />
        </Band>

        <Band tone="cream">
          <div ref={list} className="scroll-mt-24">
            <Filters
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
              updated={
                <>
                  Last updated <time dateTime={ROADMAP_UPDATED}>{ROADMAP_UPDATED}</time>.
                </>
              }
            />
          </div>
          {(shows('in-progress') || shows('committed')) && (
            <div className="mt-[var(--head)] grid gap-y-20">
              {shows('in-progress') && (
                <Stretch id="now" heading="Today" lede="Underway now. Work in flight, with what is already done inside it stated as done. No completion dates, on purpose.">
                  <Items items={of('in-progress')} empty={nothing('in-progress')} />
                </Stretch>
              )}
              {shows('committed') && (
                <Stretch
                  id="committed"
                  heading="Committed"
                  lede="The dates we owe. Program milestones with the due dates in the agreement. These are the only dates on this page for work that is not marked shipped, and the progress against them is read from the settlement logs and published on the Arc proof page rather than promised here."
                >
                  <Items items={of('committed')} empty={nothing('committed')} />
                  <div className="mt-4 flex flex-wrap gap-x-6">
                    <EvidenceLink link={{ label: 'Live progress on the Arc proof page', href: '/proof/arc' }} />
                    <EvidenceLink link={{ label: 'The computed report', href: '/api/arc/season' }} />
                  </div>
                </Stretch>
              )}
            </div>
          )}
        </Band>

        {ahead.length > 0 && (
          <Band tone="sand">
            <div className="grid gap-y-20">
              {ahead.map((s) => (
                <Stretch key={s.status} id={s.status} heading={s.heading} lede={s.lede}>
                  <Items outline items={of(s.status)} empty={nothing(s.status)} />
                </Stretch>
              ))}
            </div>
          </Band>
        )}

        {shows('shipped') && (
          <Band tone="ink">
            <Stretch id="shipped" heading="Shipped" lede="Landed, dated, and checkable. Newest first. Every item names the day it landed and a place to check it: a proof page, a live API answer, a docs page or a file in the repository.">
              <Months items={of('shipped')} open={track !== 'all'} empty={nothing('shipped')} />
            </Stretch>
          </Band>
        )}

        <Band tone="white">
          <Split title="How this list works." lede="One data file makes this page and the document on GitHub.">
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
          </Split>
        </Band>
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
