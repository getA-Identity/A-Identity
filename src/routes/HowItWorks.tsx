import { Link } from 'react-router-dom'
import { ArrowRight, Check, Minus } from 'lucide-react'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import Begin from '../components/how/Begin'
import PlaceRelay from '../components/how/PlaceRelay'
import RuleBoard from '../components/how/RuleBoard'
import TwoGates from '../components/how/TwoGates'
import { Band, BandHead, nth, Split } from '../components/site/Band'
import { CodeBlock } from '../components/site/CodeBlock'
import { Fold, Folds } from '../components/site/Fold'
import { Owl, type OwlPose } from '../components/site/Owl'
import PageStage from '../components/site/PageStage'
import { Rolling } from '../components/site/Rail'
import { Button } from '../components/ui/button'
import { DOCS_URL } from '../lib/brand'
import { faqSlug, GROUPS } from '../lib/faq'
import { usePageMeta } from '../lib/head'
import { cn } from '../lib/utils'

/**
 * /how-it-works: the page a company reads before it puts our answer into its own product.
 *
 * It answers one reader, whoever they build for: a wallet, a marketplace, a payment service, a
 * shopping agent, company spending, a tool that builds agents. They already control how much an
 * agent may spend. So the page starts with that, shows where the one missing question goes, lets
 * the reader try their own rule, says what is looked at and what cannot be, what happens on a bad
 * day, and how to begin. Every other page of the site ends with a link to this one.
 *
 * The facts are the ones of lib/faq.ts (its first group), and the questions at the end are read
 * from there, so the two can never tell different stories.
 */

const LOOKS: readonly { q: string; a: string }[] = [
  { q: 'Has this address ever been used?', a: 'A mistyped address never was.' },
  { q: 'Is it on our list of addresses nobody should pay?', a: "Then the answer is don't pay, whatever else is true." },
  { q: 'Is it the real digital dollar?', a: 'Some coins only use the name.' },
  { q: 'Is the receiver on a public list of agents?', a: 'And who holds that entry. A name on a list is not a review.' },
  { q: 'Did it prove that the wallet is its own?', a: 'Anybody can write down an address.' },
  { q: 'Who has paid it before, and for how long?', a: 'Many payers over a long time say more than one good day.' },
  { q: 'Is the same person on both sides?', a: 'Paying yourself is an easy way to look busy.' },
]

const TODAY = ['A wallet address', "An agent's public number", 'A payment link'] as const
const NOT_YET = ['A bank account', 'A card shop', 'A company name'] as const

const MISHAPS: readonly { pose: OwlPose; tone: string; title: string; text: string }[] = [
  { pose: 'resting', tone: 'tone-ink', title: 'We do not answer.', text: 'Our package lets nothing through without a clear answer. The payment waits, and your money stays where it is, because it was never with us.' },
  { pose: 'thinking', tone: 'tone-lilac', title: 'We know nothing about the receiver.', text: 'Then we say so. New is not bad, and it is never an OK. Your rule decides whether a person looks first.' },
  { pose: 'careful', tone: 'tone-sand', title: 'We are wrong.', text: 'That can happen: an answer is information, not a guarantee. It always comes with its reason, so a person can judge it.' },
]

/** What a security or finance team asks. The answers are read from lib/faq.ts. */
const TEAM = ['What do you see, and what do you keep?', 'How long does an answer take?', 'Can the answer be wrong, and can we pay anyway?', 'Can you check a shop, a supplier or a bank account?', 'What does it cost?']
const ASKED = GROUPS.flatMap((g) => g.items).filter((x) => TEAM.includes(x.q))

const ASK = `curl -sG https://a-identity.xyz/api/arbitrum/check \\
  --data-urlencode 'q=0x0000000000000000000000000000000000000000'

{
  "verdict": "dont_pay",
  "headline": "Don't pay",
  "reasons": [
    { "tone": "bad", "code": "ZERO_ADDRESS",
      "text": "This is the zero address. Anything sent to it is gone for good." }
  ], ...
}`

const PACKAGE = `import { guard, TrustDenyError } from '@a-identity/trust-guard'

try {
  await guard(receiverAgentId)   // goes on only when the answer is ALLOW
  await pay(receiverAgentId)
} catch (e) {
  if (e instanceof TrustDenyError) askAPerson(e.verdict.decision, e.verdict.reasons)
  else throw e
}`

const textLink = 'font-medium text-accent underline underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring'

export default function HowItWorks() {
  usePageMeta({
    title: 'How it works · A-Identity',
    description: 'Your limits say how much an agent may pay. We say who gets the money: one question before each payment, one of three answers with the reason, and your rule decides.',
    canonical: '/how-it-works',
  })
  return (
    <ThemeScope className="w-full">
      <main>
        <PageStage
          tone="violet"
          title="Your limits say how much. We say who."
          lede="One question just before an agent pays: who gets the money? The answer goes into your product, and your rule decides what happens."
          prop={{ node: <TwoGates /> }}
          coin={false}
        >
          <div className="flex flex-wrap items-center gap-3">
            <Button asChild size="lg">
              <Link to="/contact">
                Talk to us <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <Link to="/check">Check an address</Link>
            </Button>
          </div>
          <p className="mt-5 text-small text-foreground/80">The payments in the picture are made up.</p>
        </PageStage>

        <Band id="where" tone="white" stand>
          <BandHead title="One question, in one place." lede="An approved list covers the receivers you know. This covers the one you have never seen. Nothing else in your product changes." />
          <PlaceRelay />
        </Band>

        <Band id="rule" tone="lilac">
          <BandHead title="Three answers. You decide what each one does." lede="Change a rule and see where the payments go." />
          <RuleBoard />
          <div className="mt-[var(--gap)] grid gap-[var(--gap)] text-body text-foreground/85 lg:grid-cols-2">
            <p className="max-w-[56ch]">You write this rule in your own product. Our package starts strict: only OK to pay goes on.</p>
            <p className="max-w-[56ch]">When we know little, we say so. That is never an OK.</p>
          </div>
        </Band>

        <Band id="looks" tone="ink">
          <Split
            title="What we look at."
            lede="Every answer says what it found, and what it could not read."
            aside={
              <p className="max-w-[36ch] text-small text-foreground/80">
                Not every check reads all of this. It depends on the network and on the kind of check.{' '}
                <Link to={`/faq#${faqSlug('What do you look at?')}`} className={textLink}>
                  Which check reads what
                </Link>
              </p>
            }
          >
            <ul className="border-t border-border">
              {LOOKS.map((l, i) => (
                <li key={l.q} className="rise grid gap-x-6 gap-y-1 border-b border-border py-5 md:grid-cols-[minmax(0,1fr)_minmax(0,280px)] md:items-baseline" style={nth(i)}>
                  <span className="text-sub font-medium">{l.q}</span>
                  <span className="text-small text-foreground/80">{l.a}</span>
                </li>
              ))}
            </ul>
            <div className="mt-[var(--gap)] grid gap-[var(--gap)] sm:grid-cols-2">
              <Panel title="What you can ask about today" items={TODAY} yes note="On Arbitrum One, Robinhood Chain, Algorand and Celo. What you can paste depends on the network." />
              <Panel title="What we cannot check yet" items={NOT_YET} note="We say no to these today, so that nobody trusts an answer that was never there." />
            </div>
          </Split>
        </Band>

        <Band id="bad-day" tone="cream" stand>
          <BandHead title="When something goes wrong." lede="One day it will. This is what happens then." />
          <div className="relative">
            <Rolling from="right" className="rail-bleed absolute bottom-5 z-0" />
            <ul className="shelf md:grid-cols-3">
              {MISHAPS.map((m, i) => (
                <li key={m.title}>
                  <div className={cn('mishap rise tone', m.tone)} style={nth(i)}>
                    <h3 className="text-title font-semibold">{m.title}</h3>
                    <p className="mt-3 text-body leading-snug text-foreground/80">{m.text}</p>
                    <Owl pose={m.pose} decorative className="mishap-owl" />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </Band>

        <Band id="begin" tone="white">
          <Split title="Begin with the payments you already make." lede="Nothing moves: not your money, not your wallet, not your limits.">
            <Begin />
            <Folds className="mt-10">
              <Fold title={<span data-dev>For developers</span>} aside="Two ways to ask">
                <div data-dev className="space-y-6">
                  <p>Ask the free check directly, or let the package stand between your agent and its payment. Check the shape of every answer in your own code, and treat anything you do not recognize as no.</p>
                  <CodeBlock title="Ask directly" note="A real answer, shortened." code={ASK} />
                  <CodeBlock title="Use the package" note="npm install @a-identity/trust-guard" code={PACKAGE} />
                  <p>
                    <a href={`${DOCS_URL}/developers/sdk`} target="_blank" rel="noopener noreferrer" className={textLink}>
                      Read the docs
                    </a>
                  </p>
                </div>
              </Fold>
            </Folds>
          </Split>
        </Band>

        <Band id="team" tone="cream">
          <Split
            title="What your team will ask."
            aside={
              <Button asChild variant="secondary" size="lg">
                <Link to="/faq">
                  Read all questions <ArrowRight size={17} aria-hidden="true" />
                </Link>
              </Button>
            }
          >
            <Folds>
              {ASKED.map((x) => (
                <Fold key={x.q} title={x.q}>
                  <p>{x.a}</p>
                  {x.bullets && (
                    <ul className="mt-3 list-disc space-y-1 pl-5">
                      {x.bullets.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                  )}
                  {x.after && <p className="mt-3">{x.after}</p>}
                  {x.more && (
                    <p className="mt-3">
                      <Link to={x.more.to} className={textLink}>
                        {x.more.label}
                      </Link>
                    </p>
                  )}
                </Fold>
              ))}
              <Fold title="Who uses it today?">
                <p>It is early. Most of the payments on our proof page are still our own, and the page says so for every one of them.</p>
                <p className="mt-3">
                  <Link to="/proof" className={textLink}>
                    See every payment
                  </Link>
                </p>
              </Fold>
            </Folds>
          </Split>
        </Band>
      </main>
      <SiteFooter call={{ title: 'Show us who your agents pay.', to: '/contact', label: 'Talk to us', second: { href: '/check', label: 'Check an address' }, text: 'Send us ten receivers, and we will show you what we know about each.' }} />
    </ThemeScope>
  )
}

function Panel({ title, items, note, yes = false }: { title: string; items: readonly string[]; note: string; yes?: boolean }) {
  const Icon = yes ? Check : Minus
  return (
    <div className="rise flex flex-col rounded-panel bg-card p-6 text-card-foreground sm:p-8">
      <h3 className="text-title font-semibold">{title}</h3>
      <ul className="mt-5 space-y-3">
        {items.map((x) => (
          <li key={x} className="flex items-center gap-3 text-body">
            <Icon size={18} strokeWidth={2.6} aria-hidden="true" className={yes ? 'text-ok' : 'text-card-foreground/60'} />
            {x}
          </li>
        ))}
      </ul>
      <p className="mt-auto pt-6 text-small text-card-foreground/80">{note}</p>
    </div>
  )
}
