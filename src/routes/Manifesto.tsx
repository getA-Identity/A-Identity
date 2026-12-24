import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import PageStage from '../components/site/PageStage'
import StopsNav from '../components/site/StopsNav'
import { Band, BandHead } from '../components/site/Band'
import { Portraits } from '../components/company/Portraits'
import { ForDevelopers } from '../components/manifesto/ForDevelopers'
import { PillarsDiagram } from '../components/manifesto/PillarsDiagram'
import { Principles } from '../components/manifesto/Principles'
import { Landscape } from '../components/manifesto/Landscape'
import { Refusals } from '../components/manifesto/Refusals'
import { REVISED, SOURCES_READ } from '../components/manifesto/content'
import { usePageMeta } from '../lib/head'
import '../styles/company.css'

/**
 * /manifesto: who we are, for a company that wants to know who stands behind the check before it
 * builds on it. First the people, then what we believe: four questions, ten laws, who else works on
 * this, and what we refuse. The words live in components/manifesto/content.ts, each with its exact
 * technical wording beside it, and that wording stands behind the one fold at the foot of the page.
 */
const STOPS = [
  { id: 'people', label: 'The people' },
  { id: 'pillars', label: 'Four questions' },
  { id: 'principles', label: 'Ten laws' },
  { id: 'landscape', label: 'Who else is building' },
  { id: 'refusals', label: 'What we refuse' },
] as const

export default function Manifesto() {
  usePageMeta({
    title: 'Who we are | A-Identity',
    description:
      'Before an agent pays, A-Identity checks who gets the money. The people behind it, the four questions we ask, the ten laws we keep and the four things we refuse to do.',
    canonical: 'https://a-identity.xyz/manifesto',
  })

  return (
    <ThemeScope className="min-h-screen">
      <main>
        <PageStage
          tone="sand"
          above={<p className="text-foreground/80">Who we are. Last changed {REVISED}.</p>}
          title="How should an agent earn the right to act?"
          lede="By showing who it is, keeping to its limits and leaving a receipt. That is what we believe, and what we build."
          prop={{ owl: 'thinking' }}
        />
        <StopsNav stops={STOPS} />

        <Band id="people" tone="cream">
          <BandHead
            title="We check who gets the money."
            lede="Software now buys things and pays for work on its own. Before it pays, we look up the receiver and tell you what we found. You decide what happens next."
          />
          <Portraits />
        </Band>

        <PillarsDiagram
          title="Four questions, one check."
          lede="Three questions come before the payment and one after it. Between them stands our check. It gives you one of three answers, with the reason."
        />

        <Band id="principles" tone="white">
          <BandHead title="Ten laws we keep." lede="Each one with how the product keeps it." />
          <Principles />
        </Band>

        <Band id="landscape" tone="cream">
          <BandHead
            title="We are not the only ones asking."
            lede={`Others work on the same question from other sides, some of them very large. This is a map, not a ranking. We read their own pages on ${SOURCES_READ}.`}
          />
          <Landscape />
        </Band>

        <Band id="refusals" tone="sand" stand>
          <BandHead title="Four things we will not do." lede="The product is built this way. These are not only words on a page." />
          <Refusals />
        </Band>

        <Band tone="white" label="In one sentence">
          <blockquote className="rise max-w-[22ch] text-display font-semibold [text-wrap:balance]">
            Let agents act. Never without a name, a limit and a receipt.
          </blockquote>
          <ForDevelopers />
        </Band>
      </main>
      <SiteFooter call={{ title: 'Now tell us about you.', to: '/contact', label: 'Talk to us', second: { href: '/how-it-works', label: 'See how it works' } }} />
    </ThemeScope>
  )
}
