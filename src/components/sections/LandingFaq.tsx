import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { motion } from 'framer-motion'
import { EASE_OUT_EXPO } from '../../lib/brand'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../ui/accordion'
import { Button } from '../ui/button'

/**
 * The four questions somebody actually hesitates over before letting an agent near their
 * money. Not "what is ERC-8004", that is documentation. These are the objections, and
 * three of them are ones we would rather not be asked.
 *
 * It used to be six. Two pairs were really one question each: "do you hold my keys" and
 * "do you see my portfolio" are both the reader asking what we have access to, and "is this
 * live" and "what does it cover" are both the reader asking what is real today. Merging
 * them cost no facts and removed two clicks from a section people read standing up.
 *
 * Deliberately separate from lib/faq.ts, which is the long reference set. This is the
 * landing cut. (Also note the filename: FAQ.tsx and Faq.tsx are the same file on macOS and
 * two different files on Linux CI, so this one is unambiguously named.)
 *
 * The rule for every answer: it must be checkable. Where a claim can be verified by opening
 * a URL, the URL is in the answer. Where the honest answer is unflattering, the public
 * counters read zero, a vault bounds only the money inside it, it says so, because a
 * FAQ containing only good news reads as marketing and gets believed less than one that
 * admits something.
 *
 * `forceMount` keeps every answer in the DOM while collapsed. The footer advertises this
 * page as LLM-parsable, so an agent reading the markup should get the answers without having
 * to simulate clicks.
 */
const reveal = {
  initial: { opacity: 0, y: 24 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '-80px' },
  transition: { duration: 0.6, ease: EASE_OUT_EXPO },
}

import { FAQ_ITEMS } from '../../lib/faq'
import { track } from '../../lib/analytics'
import { SectionBackdrop } from '../ui/section-backdrop'

const linkClass = 'font-medium text-accent underline underline-offset-2 hover:no-underline'

type Item = {
  q: string
  a: ReactNode
  /**
   * The same answer as plain text, word for word with the markup removed and any linked
   * URL spelled out in brackets.
   *
   * Needed because the homepage and /faq both emit FAQPage structured data and a schema
   * field cannot carry JSX. If one of these is edited, edit index.html in the same commit:
   * scripts/check-structured-data.mjs compares the two and fails the build when they
   * disagree, because a rich result that contradicts the page is worse than no rich result.
   *
   * Keep these as single-quoted one-line strings with no apostrophes in them. The checker
   * reads them out of this source with a regex rather than importing TSX.
   */
  plain: string
}

/** Exported so /faq can carry these too. The landing shows them; /faq keeps the full set. */
export const LANDING_FAQ: Item[] = [
  {
    q: 'Do you hold my keys, move my money, or see my portfolio?',
    plain:
      'No to all three for an agent that holds its own key. A check needs no private key, no seed phrase and no account password: your agent says who it is about to pay and how much, we answer allow, ask a human or no, and the agent pays from its own wallet or does not. Our server sends a payment itself only where you choose that: from the hosted test wallet on Arc testnet, whose key Circle holds, and from a demo vault that names our server as its payer, always inside the limits you set. The spend limits sit in a vault contract you can deploy from your own wallet, and then only your signature changes them. Account state sent with a policy check is never stored. The decision log keeps a hash of it instead, so a refusal stays auditable and your balances stay yours.',
    a: (
      <>
        No to all three for an agent that holds its own key. A check needs no private key, no seed
        phrase and no account password: your agent says who it is about to pay and how much, we
        answer <strong>allow</strong>, <strong>ask a human</strong> or <strong>no</strong>, and
        the agent pays from its own wallet or does not. Our server sends a payment itself only
        where you choose that: from the hosted test wallet on Arc testnet, whose key Circle holds,
        and from a demo vault that names our server as its payer, always inside the limits you
        set. The spend limits sit in a vault contract you can deploy from your own wallet, and
        then only <em>your</em> signature changes them. Account state sent with a
        policy check is never stored. The decision log keeps a <strong>hash</strong> of it
        instead, so a refusal stays auditable and your balances stay yours.
      </>
    ),
  },
  {
    q: 'Can the agent talk its way past the limits?',
    plain:
      'No, because the limits are not a prompt: they are checked outside the model. The server holds a payment against your daily cap, your approval line and your payee list before it is sent, and when the agent pays from a vault the contract checks the same USDC limits again, so a payment over the cap reverts even if our server is wrong. Anything over a limit waits for you, and only you can approve it. When your agent asks for a policy check, a refusal cannot be recorded as carried out afterwards, and attempts to do that are counted.',
    a: (
      <>
        No, because the limits are not a prompt: they are checked outside the model. The server
        holds a payment against your daily cap, your approval line and your payee list before it
        is sent, and when the agent pays from a vault the contract checks the same USDC limits{' '}
        <em>again</em>, so a payment over the cap reverts even if our server is wrong. Anything
        over a limit waits for you, and only you can approve it. When your agent asks for a
        policy check, a refusal cannot be recorded as carried out afterwards, and attempts to do
        that are counted.
      </>
    ),
  },
  {
    q: 'What happens if you go down while my agent is running?',
    plain:
      'Your money stays where it is. An agent that holds its own key pays from its own wallet and not through us, and a hosted test wallet or a demo vault makes no payment until we are back. When our own package cannot get a verdict it refuses to pay rather than guessing, which is the safe direction to fail in, and a limit in a vault contract is enforced by the chain whether we are up or not. You do not have to take our word for whether the engine is up: this endpoint (https://a-identity-backend.onrender.com/api/guardrail-status) runs the real engine on request and answers 503 if it is not enforcing, and a monitor checks it every hour.',
    a: (
      <>
        Your money stays where it is. An agent that holds its own key pays from its own wallet
        and not through us, and a hosted test wallet or a demo vault makes no payment until we
        are back. When our own package cannot get a verdict it refuses to pay rather than guessing,
        which is the safe direction to fail in, and a limit in a vault contract is enforced by
        the chain whether we are up or not. You do not have to take our word for whether the
        engine is up:{' '}
        <a
          href="https://a-identity-backend.onrender.com/api/guardrail-status"
          target="_blank"
          rel="noopener noreferrer"
          className={linkClass}
        >
          this endpoint
        </a>{' '}
        runs the real engine on request and answers 503 if it is not enforcing, and a monitor
        checks it every hour.
      </>
    ),
  },
  {
    q: 'Is this live, and what does it cover today?',
    plain:
      'Live, on two things: a check before a payment, and USDC spend limits. The check reads who an agent or an address is and answers allow, warn or deny with its reasons. The limits are a daily cap, an approval line, a payee list and a freeze, held by the server and by a vault contract on chain. Here is the part most products would hide: the public policy counters read zero, because the engine is enforcing but no live agent has produced a decision yet, and we would rather show a zero you can verify on the public endpoint (https://a-identity-backend.onrender.com/api/traction) than a number you cannot reproduce. Two honest limits: a check weighs evidence and is not a guarantee, and a vault only bounds the money inside it, so an agent that also holds another funded wallet can still spend from that one.',
    a: (
      <>
        Live, on two things: a check before a payment, and USDC spend limits. The check reads who
        an agent or an address is and answers allow, warn or deny with its reasons. The limits
        are a daily cap, an approval line, a payee list and a freeze, held by the server and by a
        vault contract on chain. Here is the part most products would hide: the public policy
        counters read <strong>zero</strong>, because the engine is enforcing but no live agent has
        produced a decision yet, and we would rather show a zero you can verify on{' '}
        <a
          href="https://a-identity-backend.onrender.com/api/traction"
          target="_blank"
          rel="noopener noreferrer"
          className={linkClass}
        >
          the public endpoint
        </a>{' '}
        than a number you cannot reproduce. Two honest limits: a check weighs evidence and is{' '}
        <em>not a guarantee</em>, and a vault only bounds the money inside it, so an agent that
        also holds another funded wallet can still spend from that one.
      </>
    ),
  },
  {
    q: 'Which chains can my agent pay on today?',
    plain:
      'Six networks accept real payments today, led by Arc Mainnet, the newest: live since the day it opened, where an agent pays in USDC, the gas is USDC too, and Circle Gateway nanopayments make a check gasless on both sides. Then Stellar and Algorand, where the buyer also pays no fee; Robinhood Chain and Celo; and Base, where only Circle Gateway nanopayments sell now and its proof page still labels that rail unproven. Arbitrum One is live too, with real payments on record, but nothing of ours sells there now: our rail there has been paused since 2026-11-11. Testnet mirrors rehearse every change first. Every chain publishes a proof page with real transactions (https://a-identity.xyz/proof/arc is the newest), and a chain is only called live here after a real payment has been recorded on it.',
    a: (
      <>
        Six networks accept real payments today, led by <strong>Arc Mainnet</strong>, the newest:
        live since the day it opened, where an agent pays in USDC, the gas is USDC too, and
        Circle Gateway nanopayments make a check gasless on both sides. Then Stellar and
        Algorand, where the buyer also pays no fee; Robinhood Chain and Celo; and Base, where only
        Circle Gateway nanopayments sell now and its proof page still labels that rail unproven.
        Arbitrum One is live too, with real payments on record, but nothing of ours sells there
        now: our rail there has been paused since 2026-11-11. Testnet mirrors rehearse every
        change first. Every chain publishes a proof page with real transactions (
        <a href="/proof/arc" className={linkClass}>
          /proof/arc
        </a>{' '}
        is the newest), and a chain is only called <em>live</em> here after a real payment has
        been recorded on it.
      </>
    ),
  },
]

/** Landing four plus the reference set, so the link never advertises a stale number. */
const TOTAL_FAQ_COUNT = FAQ_ITEMS.length + LANDING_FAQ.length

export default function LandingFaq() {
  /**
   * Controlled rather than uncontrolled, for one reason: `forceMount` leaves the collapsed
   * answers in the DOM, un-hidden, clipped to zero height. That is what we want for crawlers
   * and agents, and wrong for a keyboard, which would otherwise tab into links nobody can
   * see. Knowing which item is open lets the other three be marked `inert`, which takes them
   * out of the tab order and out of the accessibility tree while leaving the text in the
   * markup. Radix cannot do that for us because it never tells the caller the item state.
   */
  const [open, setOpen] = useState('')

  return (
    <section id="faq" className="relative w-full overflow-hidden bg-background px-5 py-16 text-foreground sm:px-8 sm:py-20">
      <SectionBackdrop name="faq" position="right" />
      <div className="mx-auto max-w-[820px]">
        <motion.h2
          {...reveal}
          className="text-3xl font-bold leading-[1.1] tracking-tight sm:text-[2.6rem]"
          style={{ fontFamily: 'var(--font-heading)' }}
        >
          The questions worth asking first.
        </motion.h2>
        <motion.p {...reveal} className="mt-4 max-w-xl text-lg font-medium leading-relaxed text-foreground/70 sm:text-xl">
          Before you let anything move money on your behalf.
        </motion.p>

        <div className="mt-12">
          {/* Which question someone opens is the most useful thing this page can
              tell us: it names the objection that is actually stopping them.
              The question text is fixed copy, so there is nothing personal in it. */}
          <Accordion
            type="single"
            collapsible
            value={open}
            className="divide-y divide-border border-y border-border"
            onValueChange={(v) => {
              setOpen(v)
              // Closing the open item reports v as '', and Number('') is 0, which used to
              // log a phantom open of the first question every time somebody closed one.
              if (!v) return
              const idx = Number(v.replace('q', ''))
              if (Number.isInteger(idx) && LANDING_FAQ[idx]) track('faq_opened', { question: LANDING_FAQ[idx].q })
            }}
          >
            {LANDING_FAQ.map((item, i) => (
              <motion.div
                key={item.q}
                {...reveal}
                transition={{ ...reveal.transition, delay: 0.05 * i }}
              >
                <AccordionItem value={`q${i}`}>
                  <AccordionTrigger className="w-full cursor-pointer justify-between gap-6 rounded-lg py-6 text-left transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background data-[state=open]:text-accent">
                    <span className="text-base font-semibold leading-snug sm:text-lg">
                      {item.q}
                    </span>
                  </AccordionTrigger>
                  {/* forceMount keeps the answer in the DOM for agents/SEO even while
                      collapsed, so the open/close motion is a grid-rows tween (0fr -> 1fr)
                      rather than Radix's unmount animation, which forceMount defeats. */}
                  <AccordionContent
                    forceMount
                    plain
                    /* `.faq-answer` carries the transition (see index.css): Radix rewrites
                       this node's inline transition-duration, so the declaration has to
                       win with !important from a stylesheet. */
                    className="faq-answer grid data-[state=closed]:grid-rows-[0fr] data-[state=open]:grid-rows-[1fr]"
                  >
                    <div className="overflow-hidden" inert={open !== `q${i}`}>
                      <p className="max-w-[62ch] pb-7 pr-8 text-[15px] leading-[1.75] text-foreground/75">
                        {item.a}
                      </p>
                    </div>
                  </AccordionContent>
                </AccordionItem>
              </motion.div>
            ))}
          </Accordion>
        </div>

        {/* Four is the landing cut. The full reference set, categories and all, lives on /faq. */}
        <motion.div {...reveal} transition={{ ...reveal.transition, delay: 0.12 }} className="mt-8">
          <Button asChild size="lg">
            <Link to="/faq">
              Read all {TOTAL_FAQ_COUNT} questions <ArrowRight size={16} />
            </Link>
          </Button>
        </motion.div>
      </div>
    </section>
  )
}
