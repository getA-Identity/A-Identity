import { type ReactNode } from 'react'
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
  { q: 'Is there a known reason not to pay it?', a: 'For example an identity check that was taken back, or a payment service that blocked it. Our own list is short: today it holds two old wallets of ours that we no longer use.' },
  { q: 'Is it the real digital dollar?', a: 'Some coins only use the name.' },
  { q: 'Is the receiver on a public list of agents?', a: 'And who holds that entry. A name on a list is not a review.' },
  { q: 'Did it prove that the wallet is its own?', a: 'Anybody can write down an address.' },
  { q: 'Who has paid it before, and for how long?', a: 'Many payers over a long time say more than one good day.' },
  { q: 'Is the same person on both sides?', a: 'Paying yourself is an easy way to look busy.' },
]

/** Where a receiver can be checked. Where our own checks are paid is another list, and not this one. */
type Asked = { what: string; where?: string }
const TODAY: readonly Asked[] = [
  { what: 'A wallet address', where: 'On Arbitrum One, Robinhood Chain and Algorand' },
  { what: "An agent's public number", where: 'On Arbitrum One, Robinhood Chain, Arc, Base and Celo' },
  { what: 'A payment link', where: 'On Arbitrum One and Robinhood Chain' },
]
const NOT_YET: readonly Asked[] = [{ what: 'A card shop' }, { what: 'A bank account' }, { what: 'A company name' }]

const textLink = 'font-medium text-accent underline underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring'

const MISHAPS: readonly { pose: OwlPose; tone: string; title: string; text: ReactNode }[] = [
  { pose: 'resting', tone: 'tone-ink', title: 'We do not answer.', text: 'Our package lets nothing through without a clear answer. The payment waits, and your money stays where it is, because it was never with us.' },
  { pose: 'thinking', tone: 'tone-lilac', title: 'We know nothing about the receiver.', text: <>Then we say so. New is not bad. A receiver earns an OK with a <Link to="/intro" className={cn(textLink, 'whitespace-nowrap')}>public ID</Link>, a wallet it has proved is its own, and a good record over time. Until then your rule decides whether a person looks first.</> },
  { pose: 'careful', tone: 'tone-sand', title: 'We are wrong.', text: 'That can happen: an answer is information, not a guarantee. It always comes with its reason, so a person can judge it.' },
]

/**
 * What a team asks before it says yes, in this order. The answers are read from lib/faq.ts, so a
 * question that is reworded there drops out here and leaves no empty line.
 */
const TEAM = ['Do we have to ask before every payment?', 'How long does an answer take?', 'Can the answer be wrong, and can we pay anyway?', 'What do you see, and what do you keep?', 'What does it cost?']
const ALL = GROUPS.flatMap((g) => g.items)
const ASKED = TEAM.flatMap((q) => ALL.find((x) => x.q === q) ?? [])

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

/** It runs as printed: the service the package asks by default answers without a payment. */
const PACKAGE = `import { guard, TrustDenyError } from '@a-identity/trust-guard'

// An agent's number, or an address
const receiver = '9759'

try {
  await guard(receiver)
  // Only after OK to pay: your own payment
  console.log('Pay now.')
} catch (e) {
  // No clear answer: do not pay
  if (!(e instanceof TrustDenyError)) throw e
  console.log('Stopped:', e.verdict.decision)
  console.log(e.verdict.reasons)
}`

/** The one network whose own name holds a word we otherwise keep out of the page (data-names). */
const named = (text: string) => text.split(/(Robinhood Chain)/).map((part, i) => (i % 2 ? <span key={i} data-names>{part}</span> : part))

export default function HowItWorks() {
  usePageMeta({
    title: 'How it works | A-Identity',
    description: 'Your limits say how much an agent may pay. We say who gets the money: one question before each payment, one of three answers with the reason, and your rule decides.',
    canonical: 'https://a-identity.xyz/how-it-works',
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
          <BandHead
            title="One question, in one place."
            lede="An approved list covers the receivers you know. This covers the one you have never seen. Nothing else in your product changes."
            aside={
              <ul className="space-y-3 lg:max-w-[376px] text-body leading-snug text-foreground/85">
                <li className="flex gap-3">
                  <Check size={18} strokeWidth={2.6} aria-hidden="true" className="mt-0.5 shrink-0 text-accent" />
                  <span>Today we check wallet addresses, agent numbers and payment links.</span>
                </li>
                <li className="flex gap-3">
                  <Minus size={18} strokeWidth={2.6} aria-hidden="true" className="mt-0.5 shrink-0 text-foreground/75" />
                  <span>Not yet: card shops, bank accounts and company names.</span>
                </li>
              </ul>
            }
          />
          <PlaceRelay />
        </Band>

        <Band id="rule" tone="lilac">
          <BandHead title="Three answers. You decide what each one does." lede="Change a rule and see where six example payments go." />
          <RuleBoard />
          <div className="mt-[var(--head)] grid gap-[var(--gap)] text-body text-foreground/85 [text-wrap:pretty] lg:grid-cols-3">
            <p className="max-w-[56ch]">You write this rule in your own product. Our package starts strict: only OK to pay goes on.</p>
            <p className="max-w-[56ch]">Many receivers are new and have no record yet, so expect Be careful often at first. If waiting costs you more than a wrong payment would, let small amounts through.</p>
            <p className="max-w-[56ch]">Sometimes there is no answer: we could not read enough, or there is not enough history yet. Treat it like Be careful.</p>
          </div>
        </Band>

        <Band id="looks" tone="ink">
          <Split
            title="What we look at."
            lede="Every answer says what it found, and what it could not read."
            aside={
              <div className="max-w-[36ch] space-y-3 text-small text-foreground/80">
                <p>
                  Not every check reads all of this. It depends on the network and on the kind of check.{' '}
                  <Link to={`/faq#${faqSlug('What do you look at?')}`} className={textLink}>
                    Which check reads what
                  </Link>
                </p>
                <p>{named('The free check on Arbitrum One and Robinhood Chain says Looks right instead of OK to pay, because it does not read past payments.')}</p>
              </div>
            }
          >
            <ul className="border-t border-border">
              {LOOKS.map((l, i) => (
                <li key={l.q} className="rise grid gap-x-6 gap-y-1 border-b border-border py-5 md:grid-cols-[5fr_4fr] lg:grid-cols-2 md:items-baseline" style={nth(i)}>
                  <span className="text-sub font-medium">{l.q}</span>
                  <span className="text-small text-foreground/80 [text-wrap:pretty]">{l.a}</span>
                </li>
              ))}
            </ul>
            <div className="mt-[var(--gap)] grid gap-[var(--gap)] sm:grid-cols-2">
              <Panel title="What you can ask about today" items={TODAY} yes note={<>What you can paste depends on the network. <Link to="/explorer" className={textLink}>Look up an agent</Link></>} />
              <Panel title="What we cannot check yet" items={NOT_YET} note="We say no to these today, so that nobody trusts an answer that was never there." />
            </div>
          </Split>
        </Band>

        <Band id="bad-day" tone="cream" stand>
          <BandHead title="When something goes wrong." lede="One day it will. This is what happens then." />
          <div className="relative">
            {/* In one column the blocks fill the window and only a slice of the token would show. */}
            <Rolling from="right" className="rail-bleed absolute bottom-5 z-0 max-lg:hidden" />
            <ul className="shelf lg:grid-cols-3">
              {MISHAPS.map((m, i) => (
                <li key={m.title}>
                  <div className={cn('mishap rise tone', m.tone)} style={nth(i)}>
                    <h3 className="text-title font-semibold">{m.title}</h3>
                    <p className="text-body leading-snug text-foreground/80">{m.text}</p>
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
              <Fold title={<span data-dev>For developers</span>} aside="Two ways to ask" className="[&>div]:max-w-none [&>div]:pr-0">
                <div data-dev className="space-y-6 [&>p]:max-w-[68ch]">
                  <p>Let the package stand between your agent and its payment, or ask the free check directly. In code OK to pay is ALLOW, Be careful is WARN and Don&apos;t pay is DENY.</p>
                  <p>
                    The service the package asks by default answers for free. On Arc and Algorand each check is paid, from your own wallet:{' '}
                    <a href={`${DOCS_URL}/developers/sdk`} target="_blank" rel="noopener noreferrer" className={textLink}>
                      read how in the docs
                    </a>
                    .
                  </p>
                  <CodeBlock title="Use the package" note="npm install @a-identity/trust-guard" code={PACKAGE} />
                  <CodeBlock title="Ask directly" note="A real answer, shortened. Treat anything you do not recognize as no." code={ASK} />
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
                  <p>{named(x.a)}</p>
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

function Panel({ title, items, note, yes = false }: { title: string; items: readonly Asked[]; note: ReactNode; yes?: boolean }) {
  const Icon = yes ? Check : Minus
  return (
    <div className="rise flex flex-col rounded-panel bg-card p-6 text-card-foreground sm:p-8">
      <h3 className="text-title font-semibold [text-wrap:balance]">{title}</h3>
      <ul className="mt-5 space-y-3">
        {items.map((x) => (
          <li key={x.what} className="flex gap-3 text-body leading-snug">
            <Icon size={18} strokeWidth={2.6} aria-hidden="true" className={cn('mt-0.5 shrink-0', yes ? 'text-ok' : 'text-card-foreground/75')} />
            <span>
              {x.what}
              {x.where && <span className="mt-0.5 block text-small text-card-foreground/80">{named(x.where)}</span>}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-auto pt-6 text-small text-card-foreground/80">{note}</p>
    </div>
  )
}
