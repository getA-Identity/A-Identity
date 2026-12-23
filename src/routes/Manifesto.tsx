import type { ReactNode } from 'react'
import SiteHeader from '../components/site/SiteHeader'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import PageStage from '../components/site/PageStage'
import StopsNav from '../components/site/StopsNav'
import { SectionShell } from '../components/ui/section'
import { DisplayHeading, Lede } from '../components/ui/display'
import { PillarsDiagram } from '../components/manifesto/PillarsDiagram'
import { Principles } from '../components/manifesto/Principles'
import { MechanismMap } from '../components/manifesto/MechanismMap'
import { Landscape } from '../components/manifesto/Landscape'
import { Refusals } from '../components/manifesto/Refusals'
import { REVISED } from '../components/manifesto/content'
import { DOCS_URL } from '../lib/brand'
import { usePageMeta } from '../lib/head'
import '../styles/reading.css'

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

/** The sections clip sideways only: the owl beside the laws is sticky, and a section that hides
 *  its overflow would hold it still. */
function Part({ id, heading, lede, children }: { id: string; heading: string; lede: string; children: ReactNode }) {
  return (
    <SectionShell id={id} className="overflow-visible overflow-x-clip">
      <DisplayHeading className="max-w-[20ch]">{heading}</DisplayHeading>
      <Lede className="mt-4 max-w-[60ch]">{lede}</Lede>
      <div className="mt-12 sm:mt-16">{children}</div>
    </SectionShell>
  )
}

export default function Manifesto() {
  usePageMeta({
    title: 'Manifesto | A-Identity',
    description:
      'How should autonomous agents earn the right to act? Four pillars, ten principles and the mechanism behind each: identity, authority, boundaries and accountability, placed in the 2026 landscape of agent trust and payments.',
    canonical: 'https://a-identity.xyz/manifesto',
  })

  return (
    <ThemeScope className="min-h-screen">
      <SiteHeader />
      <main>
        <PageStage
          title="How should autonomous agents earn the right to act?"
          lede="Identity enables autonomy. Authority defines its limits. Accountability makes it trustworthy."
          prop={{ owl: 'thinking' }}
        >
          <p className="text-base text-foreground/75">Manifesto, revised {REVISED}. One trust layer. Many ecosystems.</p>
        </PageStage>
        <StopsNav stops={STOPS} />

        <SectionShell className="pb-0 sm:pb-0">
          <div className="max-w-[640px] space-y-6 text-lg leading-[1.65] text-foreground/85 sm:text-[19px]">
            <p className="text-[clamp(1.375rem,1.2rem+0.8vw,1.75rem)] font-medium leading-[1.36] tracking-[-0.018em] text-foreground">
              Software now buys data, calls tools and pays for work on its own. The question is no longer whether agents will act. It is what gives an action standing: who did it, for whom, within what limits, and what remains once it is done.
            </p>
            <p>
              This page is our answer, written for investors, grant programs, partners and researchers as much as for developers. The laws are short on purpose. The mechanism under each one is how we keep it, and the landscape section places us among the other answers being built in 2026.
            </p>
          </div>
        </SectionShell>

        <Part
          id="pillars"
          heading="An action passes through four questions."
          lede="Identity, authority, boundaries and accountability. The gate in the middle answers ALLOW, WARN or DENY, and the receipt outlives the action that produced it."
        >
          <PillarsDiagram />
        </Part>

        <Part
          id="principles"
          heading="Ten laws, each with the part of the product that keeps it."
          lede="Written to last the way simple laws do, and tied to a mechanism so that none of them stays a slogan."
        >
          <Principles />
        </Part>

        <Part
          id="mechanisms"
          heading="Five words of the manifesto, five parts of the product."
          lede="Identity, authority, decision, evidence and network trust each name one thing you can call, read or verify today."
        >
          <MechanismMap />
        </Part>

        <Part
          id="landscape"
          heading="Different answers to the same question."
          lede="Card networks, platforms, open rails and registries are each deciding how an agent proves who it is and how far it may go. Read this as a map, not a scoreboard: every row states what we could verify, with the date we read it."
        >
          <Landscape />
        </Part>

        <Part id="refusals" heading="Four things we will not do." lede="Each one is a line the code enforces, not a promise in a document.">
          <Refusals />
        </Part>

        <SectionShell size="lg" className="pb-4 sm:pb-8">
          <blockquote className="max-w-[24ch] text-[clamp(2.125rem,1.25rem+3.3vw,3.875rem)] font-semibold leading-[1.04] tracking-[-0.036em] [text-wrap:balance]">
            Autonomous systems should be free to act, but never free from identity, authority or accountability.
          </blockquote>
          <p className="mt-8 max-w-[52ch] text-[17px] leading-relaxed text-foreground/75">
            Chain changes. A-Identity remains. The long version is in{' '}
            <a href={DOCS_URL} target="_blank" rel="noopener noreferrer" className="font-medium text-accent underline underline-offset-4 hover:no-underline dark:text-[#b79cff]">
              the docs
            </a>
            .
          </p>
        </SectionShell>
      </main>
      <SiteFooter call={{ title: 'See how it is built.', to: '/architecture', label: 'Architecture', second: { href: '/explorer', label: 'Open the explorer' } }} />
    </ThemeScope>
  )
}
