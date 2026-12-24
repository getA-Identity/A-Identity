import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../ui/accordion'
import { Band, Split } from '../site/Band'
import { Button } from '../ui/button'

/**
 * The questions a company asks before it puts our answer into its own product, in the order they
 * come: what we add to limits they already have, what we can and cannot check, do we hold the money,
 * what if we are down, what is real today, and on which networks. The first two are what the
 * readers of a first version missed; how our own limits resist an agent stands on /faq, under the limits.
 *
 * In plain words: the exact technical names stand on /faq, under "For developers", and in the docs.
 *
 * Deliberately separate from lib/faq.ts, which is the long reference set. This is the
 * landing cut. (Also note the filename: FAQ.tsx and Faq.tsx are the same file on macOS and
 * two different files on Linux CI, so this one is unambiguously named.)
 *
 * The rule for every answer: it must be checkable. Where a claim can be verified by opening
 * a URL, the URL is in the answer. Where the honest answer is unflattering (few decisions so
 * far, a vault limits only the money inside it, most payments are our own) it says so, because
 * a FAQ containing only good news gets believed less than one that admits something. No count
 * is typed here: the public count moved off zero in November 2026 while this page still said zero.
 *
 * `forceMount` keeps every answer in the DOM while collapsed. The footer advertises this
 * page as LLM-parsable, so an agent reading the markup should get the answers without having
 * to simulate clicks.
 */
import { FAQ_ITEMS } from '../../lib/faq'
import { track } from '../../lib/analytics'

/** The two places where a reader can check an answer without us. */
const STATUS_URL = 'https://a-identity-backend.onrender.com/api/guardrail-status'
const COUNT_URL = 'https://a-identity-backend.onrender.com/api/traction'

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
    q: 'We already have limits. What does this add?',
    plain:
      'Your limits say how much. We say who. A payment can be inside every limit, approved by everybody, and still go to the wrong receiver. The check is one more question just before the payment, and your limits stay as they are.',
    a: (
      <>
        Your limits say how much. We say who. A payment can be inside every limit, approved by
        everybody, and still go to the wrong receiver. The check is one more question just before
        the payment, and your limits stay as they are.
      </>
    ),
  },
  {
    q: 'Can you check a shop, a supplier or a bank account?',
    plain:
      'Not today. We do not check bank accounts, card shops or company names. We check wallet addresses, agents by their public number, and payment links. Addresses work on Arbitrum One, Robinhood Chain and Algorand. Agent numbers work on Arbitrum One, Robinhood Chain, Arc, Base and Celo. Payment links work on Arbitrum One and Robinhood Chain. So what you can paste depends on the network. You can try it with an address (https://a-identity.xyz/check).',
    a: (
      <>
        Not today. We do not check bank accounts, card shops or company names. We check wallet
        addresses, agents by their public number, and payment links. Addresses work on Arbitrum One,{' '}
        <span data-names>Robinhood Chain</span> and Algorand. Agent numbers work on Arbitrum One,{' '}
        <span data-names>Robinhood Chain</span>, Arc, Base and Celo. Payment links work on Arbitrum
        One and <span data-names>Robinhood Chain</span>. So what you can paste depends on the
        network.{' '}
        <Link to="/check" className={linkClass}>
          You can try it with an address
        </Link>
        .
      </>
    ),
  },
  {
    q: 'Do you hold our money or our keys?',
    plain:
      'Neither. You tell us who is about to be paid, we answer, and the payment leaves from the wallet it always did. We need no key and no password. Our own server sends a payment only where you choose that: from a test wallet with test money, whose key Circle keeps, or from a demo vault, a locked box with your limits, that names our server as the one who pays. If a decision needs facts about your account, we store only a fingerprint of them.',
    a: (
      <>
        Neither. You tell us who is about to be paid, we answer, and the payment leaves from the
        wallet it always did. We need no key and no password. Our own server sends a payment only
        where you choose that: from a test wallet with test money, whose key Circle keeps, or from a
        demo vault, a locked box with your limits, that names our server as the one who pays. If a
        decision needs facts about your account, we store only a fingerprint of them.
      </>
    ),
  },
  {
    q: 'What happens if you are slow or down?',
    plain:
      'The payment waits, and your money stays where it is. Our package lets a payment go on only after a clear answer. If you ask our service directly, you decide how long to wait. Payments that our server sends for you, from a test wallet or a demo vault, stop until we are back. The limits in a vault hold without us. Our status check (https://a-identity-backend.onrender.com/api/guardrail-status) tests the limits each time you open it, and shows an error if they do not work. A monitor opens it every hour.',
    a: (
      <>
        The payment waits, and your money stays where it is. Our package lets a payment go on only
        after a clear answer. If you ask our service directly, you decide how long to wait. Payments
        that our server sends for you, from a test wallet or a demo vault, stop until we are back.
        The limits in a vault hold without us.{' '}
        <a href={STATUS_URL} target="_blank" rel="noopener noreferrer" className={linkClass}>
          Our status check
        </a>{' '}
        tests the limits each time you open it, and shows an error if they do not work. A monitor
        opens it every hour.
      </>
    ),
  },
  {
    q: 'Is this live, and what does it cover today?',
    plain:
      'Two things are live: the check before a payment, and spending limits in USDC. The check gives one of three answers with its reasons, or says that it could not read enough. The limits are a daily limit, an amount from which a person has to approve, an approved list and a stop for everything. A check weighs what is known, so it is not a guarantee. A vault limits only the money inside it, and an agent with a second wallet can still spend from that one. Few decisions about limits have been made so far. The public count (https://a-identity-backend.onrender.com/api/traction) shows how few.',
    a: (
      <>
        Two things are live: the check before a payment, and spending limits in USDC. The check
        gives one of three answers with its reasons, or says that it could not read enough. The
        limits are a daily limit, an amount from which a person has to approve, an approved list and
        a stop for everything. A check weighs what is known, so it is{' '}
        <strong>not a guarantee</strong>. A vault limits only the money inside it, and an agent with
        a second wallet can still spend from that one. Few decisions about limits have been made so
        far.{' '}
        <a href={COUNT_URL} target="_blank" rel="noopener noreferrer" className={linkClass}>
          The public count
        </a>{' '}
        shows how few.
      </>
    ),
  },
  {
    q: 'Which networks can we use today?',
    plain:
      'Our checks can be paid for on six: Arc, since the day it opened, then Stellar, Algorand, Robinhood Chain, Celo and Base. The buyer pays no network fee for a check on any of them. When a payment comes straight from a wallet on Arc or Robinhood Chain, a small fixed fee of ours is part of the price, and you see it before you pay. On Base it works only through a service Circle runs, and no payment is recorded that came that way yet. On Arbitrum One we have sold nothing since 2026-11-11, but the free check still reads it. Where we can check a receiver is a different list, and it depends on what you paste. Each network has a page (https://a-identity.xyz/proof) with its real payments, most of them our own.',
    a: (
      <>
        Our checks can be paid for on six: Arc, since the day it opened, then Stellar, Algorand,{' '}
        <span data-names>Robinhood Chain</span>, Celo and Base. The buyer pays no network fee for a
        check on any of them. When a payment comes straight from a wallet on Arc or{' '}
        <span data-names>Robinhood Chain</span>, a small fixed fee of ours is part of the price, and
        you see it before you pay. On Base it works only through a service Circle runs, and no
        payment is recorded that came that way yet. On Arbitrum One we have sold nothing since
        2026-11-11, but the free check still reads it. Where we can check a receiver is a different
        list, and it depends on what you paste.{' '}
        <Link to="/proof" className={linkClass}>
          Each network has a page
        </Link>{' '}
        with its real payments, most of them our own.
      </>
    ),
  },
]

/** The ones here plus the reference set, so the link never advertises a stale number. */
const TOTAL_FAQ_COUNT = FAQ_ITEMS.length + LANDING_FAQ.length

export default function LandingFaq() {
  /**
   * Controlled rather than uncontrolled, for one reason: `forceMount` leaves the collapsed
   * answers in the DOM, un-hidden, clipped to zero height. That is what we want for crawlers
   * and agents, and wrong for a keyboard, which would otherwise tab into links nobody can
   * see. Knowing which item is open lets the others be marked `inert`, which takes them
   * out of the tab order and out of the accessibility tree while leaving the text in the
   * markup. Radix cannot do that for us because it never tells the caller the item state.
   */
  const [open, setOpen] = useState('')

  return (
    <Band id="faq" tone="cream">
      <Split
        title="Questions worth asking first."
        aside={
          <Button asChild variant="secondary" size="lg">
            <Link to="/faq">
              Read all {TOTAL_FAQ_COUNT} questions <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </Button>
        }
      >
        {/* Which question someone opens is the most useful thing this page can
            tell us: it names the objection that is actually stopping them.
            The question text is fixed copy, so there is nothing personal in it. */}
        <Accordion
          type="single"
          collapsible
          value={open}
          className="border-b border-border"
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
            <AccordionItem key={item.q} value={`q${i}`} className="rise border-t border-border">
              <AccordionTrigger
                hideChevron
                className="w-full cursor-pointer justify-between gap-6 rounded-xl min-h-[84px] py-5 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="text-sub font-medium [text-wrap:balance]">{item.q}</span>
                <span
                  aria-hidden="true"
                  className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-row transition-colors duration-200 group-hover:bg-accent group-hover:text-white group-data-[state=open]:bg-accent group-data-[state=open]:text-white"
                >
                  <span className="absolute h-[2px] w-3.5 rounded-full bg-current" />
                  <span className="absolute h-3.5 w-[2px] rounded-full bg-current transition-transform duration-300 ease-[var(--ease-enter)] group-data-[state=open]:rotate-90 motion-reduce:transition-none" />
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
                  <p className="max-w-[66ch] pb-8 pr-4 text-body text-foreground/80">{item.a}</p>
                </div>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </Split>
    </Band>
  )
}
