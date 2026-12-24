import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import PageStage from '../components/site/PageStage'
import StopsNav from '../components/site/StopsNav'
import { Band, BandHead } from '../components/site/Band'
import { PillarsDiagram } from '../components/manifesto/PillarsDiagram'
import { Principles } from '../components/manifesto/Principles'
import { MechanismMap } from '../components/manifesto/MechanismMap'
import { Landscape } from '../components/manifesto/Landscape'
import { Refusals } from '../components/manifesto/Refusals'
import { REVISED } from '../components/manifesto/content'
import { DOCS_URL } from '../lib/brand'
import { usePageMeta } from '../lib/head'
import '../styles/company.css'

/**
 * /manifesto: the public reference for investors, grant programs, partners and researchers
 * as much as for developers. The argument runs in one direction: the question (how should
 * an agent earn the right to act), the four questions an action passes through, the ten laws
 * with the mechanism that keeps each one, the 2026 landscape read against dated sources,
 * what we refuse, and the closing statement. Copy lives in components/manifesto/content.ts.
 */
const STOPS = [
  { id: 'pillars', label: 'Four questions' },
  { id: 'principles', label: 'Ten laws' },
  { id: 'mechanisms', label: 'Five parts' },
  { id: 'landscape', label: 'Who else is building' },
  { id: 'refusals', label: 'What we refuse' },
] as const

export default function Manifesto() {
  usePageMeta({
    title: 'Manifesto | A-Identity',
    description:
      'How should autonomous agents earn the right to act? Four pillars, ten principles and the mechanism behind each: identity, authority, boundaries and accountability, placed in the 2026 landscape of agent trust and payments.',
    canonical: 'https://a-identity.xyz/manifesto',
  })

  return (
    <ThemeScope className="min-h-screen">
      <main>
        <PageStage
          tone="sand"
          above={<p className="text-foreground/80">Manifesto, revised {REVISED}. One trust layer. Many ecosystems.</p>}
          title="How should autonomous agents earn the right to act?"
          lede="Identity enables autonomy. Authority defines its limits. Accountability makes it trustworthy."
          prop={{ owl: 'thinking' }}
        />
        <StopsNav stops={STOPS} />

        <Band tone="cream" label="What this page is">
          <div className="grid-12 items-end">
            <p className="text-title font-medium lg:col-span-7">
              Software now buys data, calls tools and pays for work on its own. The question is no longer whether agents will act. It is what gives an action standing: who did it, for whom, within what limits, and what remains once it is done.
            </p>
            <p className="text-body text-foreground/80 lg:col-span-4 lg:col-start-9">
              This page is our answer, written for investors, grant programs, partners and researchers as much as for developers. The laws are short on purpose. The mechanism under each one is how we keep it, and the landscape section places us among the other answers being built in 2026.
            </p>
          </div>
        </Band>

        <PillarsDiagram
          title="An action passes through four questions."
          lede="Identity, authority, boundaries and accountability. The gate in the middle answers ALLOW, WARN or DENY, and the receipt outlives the action that produced it."
        />

        <Band id="principles" tone="white">
          <BandHead title="Ten laws, each with the part of the product that keeps it." lede="Written to last the way simple laws do, and tied to a mechanism so that none of them stays a slogan." />
          <Principles />
        </Band>

        <Band id="mechanisms" tone="violet">
          <BandHead title="Five words of the manifesto, five parts of the product." lede="Identity, authority, decision, evidence and network trust each name one thing you can call, read or verify today." />
          <MechanismMap />
        </Band>

        <Band id="landscape" tone="cream">
          <BandHead
            title="Different answers to the same question."
            lede="Card networks, platforms, open rails and registries are each deciding how an agent proves who it is and how far it may go. Read this as a map, not a scoreboard: every row states what we could verify, with the date we read it."
          />
          <Landscape />
        </Band>

        <Band id="refusals" tone="sand" stand>
          <BandHead title="Four things we will not do." lede="Each one is a line the code enforces, not a promise in a document." />
          <Refusals />
        </Band>

        <Band tone="white" label="In one sentence">
          <blockquote className="rise max-w-[24ch] text-display font-semibold [text-wrap:balance]">
            Autonomous systems should be free to act, but never free from identity, authority or accountability.
          </blockquote>
          <p className="mt-8 max-w-[52ch] text-body text-foreground/75">
            Chain changes. A-Identity remains. The long version is in{' '}
            <a href={DOCS_URL} target="_blank" rel="noopener noreferrer" className="rounded-sm font-medium text-accent underline underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
              the docs
            </a>
            .
          </p>
        </Band>
      </main>
      <SiteFooter call={{ title: 'See how it is built.', to: '/architecture', label: 'Architecture', second: { href: '/explorer', label: 'Open the explorer' } }} />
    </ThemeScope>
  )
}
