import { useMemo, useRef, useState } from 'react'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import PageStage from '../components/site/PageStage'
import { Fold, Folds } from '../components/site/Fold'
import { Band, BandHead, Split } from '../components/site/Band'
import { Skyline } from '../components/company/Skyline'
import { Filters, Items, Months, Stretch } from '../components/company/RoadList'
import { ChainList, EvidenceLink } from '../components/roadmap/RoadItem'
import { type StatusFilter, type TrackFilter } from '../components/roadmap/roadmap-ui'
import { CHAINS, CHAIN_SETTLEMENT_PAUSED, type Chain } from '../lib/chains'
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
 * /roadmap: what is done, with the day and a place to check it; what we work on; the goals we signed
 * with a partner program, with their due dates; and what comes next, without a date on purpose.
 * The data is lib/roadmap.ts, which also generates the ROADMAP.md on GitHub. This page shows its
 * plain words and keeps the exact ones, which that document prints, behind "For developers".
 * The dates of both promised goals have passed. The page says so and says nothing about the outcome:
 * the numbers stand on /proof/arc, which counts them. A third goal needs new words over that list.
 * Counts and the state of each network are derived at render time, never typed.
 */
const ROADMAP_MD: { label: string; href: string } = { label: 'ROADMAP.md on GitHub', href: `${ROADMAP_REPO}/blob/main/ROADMAP.md` }

/** What lies ahead of the work in hand, the nearest first, each further from certain. */
const AHEAD: readonly { status: RoadmapStatus; heading: string; lede: string }[] = [
  {
    status: 'next',
    heading: 'Next',
    lede: 'What follows, in this order. There is no date, because it would only be a guess.',
  },
  {
    status: 'later',
    heading: 'Later',
    lede: 'We want these. They move up when the work before them is done.',
  },
]

export default function Roadmap() {
  usePageMeta({
    title: 'Roadmap | A-Identity',
    description:
      'What A-Identity has done, with the day and a place to check it, what we are working on now, what we promised, and what comes next.',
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
  const of = (s: RoadmapStatus) => inTrack.filter((i) => i.status === s)
  // A part of the product with nothing under a status leaves that status out. One that was pressed
  // stays and says that it is empty.
  const shows = (s: RoadmapStatus) => (status === 'all' ? track === 'all' || of(s).length > 0 : status === s)
  const nothing = (s: RoadmapStatus) => `Nothing ${track === 'all' ? '' : `under ${trackMeta(track).plain} `}here${s === 'shipped' ? ' yet' : ''}. Pick another part of the product, or show everything.`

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
              <span className="block">Done, with proof.</span> <span className="block">The rest in order.</span>
            </>
          }
          lede="Everything we finished has its day and a place to check it. What comes later has no date, because we might not keep it."
          prop={{ object: 'record' }}
        />

        <Band tone="white" stand>
          <BandHead title="How far we are." lede="Press a block to see only that part." className="!mb-0" />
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
                <Stretch id="now" heading="Now" lede="We are working on these. There is no end date, on purpose.">
                  <Items items={of('in-progress')} empty={nothing('in-progress')} />
                </Stretch>
              )}
              {shows('committed') && (
                <Stretch
                  id="committed"
                  heading="Promised"
                  lede="Two goals we signed with a partner program. Both dates have passed. The numbers so far stand on our page about Arc, counted from the payment records."
                >
                  <Items items={of('committed')} empty={nothing('committed')} />
                  <div className="mt-4 flex flex-wrap gap-x-6">
                    <EvidenceLink link={{ label: 'See the numbers on Arc', href: '/proof/arc' }} />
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
            <Stretch id="shipped" heading="Done" lede="Newest first. Nearly every payment with real money so far came from our own wallets, and we label those as ours.">
              <Months items={of('shipped')} open={track !== 'all'} empty={nothing('shipped')} />
            </Stretch>
          </Band>
        )}

        <Band tone="white">
          <Split title="How this list works." lede="Tell us what you need. That moves things up.">
            <Folds>
              <Fold id="influence" title="How to move something up this list" open>
                <p>Tell us what you need, and how we would both see that it is done. That is the fastest way to move it up.</p>
                <div className="mt-2 flex flex-wrap gap-x-6">
                  <EvidenceLink link={{ label: 'Write to us', href: '/contact' }} />
                  {ROADMAP_INFLUENCE.filter((l) => l.href.includes('discord')).map((l) => (
                    <EvidenceLink key={l.href} link={l} />
                  ))}
                </div>
              </Fold>
              <Fold title="What each word means">
                <dl className="space-y-3">
                  {ROADMAP_STATUSES.map((s) => (
                    <div key={s.id} className="grid gap-x-6 sm:grid-cols-[7.5rem_1fr]">
                      <dt className="font-medium text-foreground">{s.plain.label}</dt>
                      <dd>{s.plain.rule}</dd>
                    </div>
                  ))}
                </dl>
              </Fold>
              <Networks />
              <Fold title="For developers">
                <div data-dev>
                  <p>
                    Name the chain, the rail and the evidence you expect. An issue that says what it would take to call something shipped is the fastest way to move it up. A chain lands as a registry entry plus at most one adapter, never as scattered special cases; CONTRIBUTING.md carries the rule.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-x-6">
                    {ROADMAP_INFLUENCE.filter((l) => !l.href.includes('discord') && l.href !== '/contact').map((l) => (
                      <EvidenceLink key={l.href} link={l} />
                    ))}
                  </div>
                  <p className="mt-6 font-medium text-foreground">The rules this page keeps</p>
                  <ul className="mt-2 space-y-3">
                    {ROADMAP_PRINCIPLES.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                  <p className="mt-3">ROADMAP.md is generated from the same data as this page and prints the exact wording of every item. If it is out of date, the build fails.</p>
                  <EvidenceLink link={ROADMAP_MD} />
                  <EvidenceLink link={{ label: 'The computed report for the Arc program', href: '/api/arc/season' }} />
                </div>
              </Fold>
            </Folds>
          </Split>
        </Band>
      </main>
      <SiteFooter call={{ title: 'Tell us what is missing.', to: '/contact', label: 'Talk to us', second: { href: '/how-it-works', label: 'See how it works' } }} />
    </ThemeScope>
  )
}

/**
 * Every network by what a buyer asks about it: does real money go there? The registry calls a network
 * live when our own agent or payment has been there, and that is also true of a test network and of
 * the one where we have stopped selling. Read from the generated registry mirror, never typed.
 */
const PLACES: readonly { name: string; is: (c: Chain) => boolean }[] = [
  { name: 'Real money', is: (c) => !c.testnet && c.status === 'live' && !CHAIN_SETTLEMENT_PAUSED[c.id] },
  { name: 'Free check only', is: (c) => !c.testnet && c.status === 'live' && Boolean(CHAIN_SETTLEMENT_PAUSED[c.id]) },
  { name: 'Test money', is: (c) => c.testnet && (c.status === 'live' || c.status === 'beta') },
  { name: 'In testing', is: (c) => !c.testnet && c.status === 'beta' },
  { name: 'Planned', is: (c) => c.status === 'planned' },
  { name: 'Ended', is: (c) => c.status === 'deprecated' },
]

function Networks() {
  const groups = PLACES.map((p) => ({ name: p.name, chains: CHAINS.filter(p.is) })).filter((g) => g.chains.length > 0)
  const paused = CHAINS.flatMap((c) => (CHAIN_SETTLEMENT_PAUSED[c.id] ? [{ name: c.name, since: CHAIN_SETTLEMENT_PAUSED[c.id]?.since }] : []))
  return (
    <Fold title="Which networks take real money" aside={<span className="hidden sm:inline">{groups.map((g) => `${g.chains.length} ${g.name.toLowerCase()}`).join(', ')}</span>}>
      <dl className="space-y-4">
        {groups.map((g) => (
          <div key={g.name} className="grid gap-x-6 gap-y-2 sm:grid-cols-[8.5rem_1fr]">
            <dt className="font-medium text-foreground">{g.name}</dt>
            <dd>
              <ChainList chains={g.chains} label={`${g.name}: networks`} />
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-4">Real money means that our paid checks are sold there. On Base that is only through a service Circle runs, and no payment is recorded that came that way yet.</p>
      {paused.map((p) => (
        <p key={p.name} className="mt-3">
          On {p.name} we have sold nothing since {p.since}. The free check still reads it.
        </p>
      ))}
    </Fold>
  )
}
