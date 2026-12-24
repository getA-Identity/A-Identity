import { type ReactNode } from 'react'
import { Mail } from 'lucide-react'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import PageStage from '../components/site/PageStage'
import StopsNav from '../components/site/StopsNav'
import { Band, Split, type Tone } from '../components/site/Band'
import { Button } from '../components/ui/button'
import { useHashScroll } from '../hooks/useHashScroll'
import { CONTACT } from '../lib/brand'
import { usePageMeta } from '../lib/head'
import '../styles/reading.css'

/**
 * /privacy: what we keep about a visitor, who else sees it, and the terms, on one short page.
 * /terms leads to its last floor. A calm page on purpose and without a picture: every one of our
 * pictures says something, and none of them says "this is what we keep".
 *
 * Every sentence states what the code does today. So a change to what we send, store or show
 * (lib/analytics.ts, the sign-in, the checks, the forms, a new company behind the site) changes
 * the sentence here too, and the date with it.
 */

const UPDATED = '24 December 2026'

type Row = { label: string; text: ReactNode }
type Group = { id: string; title: string; rows: readonly Row[] }

/** Privacy by the moment a visitor is in, so a reader finds their own case first. */
const PRIVACY: readonly Group[] = [
  {
    id: 'visit',
    title: 'When you visit',
    rows: [
      {
        label: 'Visits',
        text: 'Google Analytics counts visits, with its advertising features switched off. Google learns which page you open, which page you came from, basic facts about your browser and device, and the links you follow to other sites. If you told your browser that you do not want to be tracked, no cookie is set for this, but Google still gets the visit.',
      },
      {
        label: 'Your browser',
        text: 'Your browser keeps a few things on your own device, such as the colours you chose, the email or wallet address you signed in with, the wallet you used last and your place in a setup. Answers you paid for on a check page stay until you close the tab.',
      },
      {
        label: 'Your internet address',
        text: 'Every visit comes with an internet address (IP address). Our server uses it to limit how often one visitor can ask. If you search the marketplace without signing in, we store a count for the day under it.',
      },
    ],
  },
  {
    id: 'account',
    title: 'When you sign in',
    rows: [
      {
        label: 'Signing in',
        text: 'You need no account to look up an agent or run a check. Signing in sets a cookie that lasts up to seven days, and signing out removes it. If you sign in with a wallet, we get its public address and a signature. If you sign in with your email, you get a link that works for 15 minutes.',
      },
      {
        label: 'What we store',
        text: 'Signing in alone stores nothing in our database. What you do after that is stored under your email or wallet address: your agents, their limits and payments, your jobs, linked wallets, ratings, follows and photo. Anyone can see your agents and what they did last, payments included, your ratings, and jobs you offer to others. A rating or a follow shows the address you signed in with.',
      },
    ],
  },
  {
    id: 'checks',
    title: 'When you check or pay',
    rows: [
      {
        label: 'Checks',
        text: 'What you type goes to our server, which looks it up in public records and with data services. If you paste a link, our server may open it. That site then sees our server, not you. We do not store lookups or free checks in our database.',
      },
      {
        label: 'Paid checks',
        text: (
          <>
            A paid check leaves a payment on a public network, where anyone can see it and nobody can delete it, us included. We also write down which check it was, the amount, the paying wallet and the payment, and show recent ones on our record pages. These lists do not show who you asked about. If you pay straight from a wallet on Arc or <span data-names>Robinhood Chain</span>, we also keep a code made from your question, so that nobody can use your payment for another one. We do not publish that code.
          </>
        ),
      },
      {
        label: 'Vaults',
        text: "A vault is a locked box that keeps your limits. We publish a list of the vaults with real money on Arc, with their owners' wallets. A check bought for a payment from a vault is published too, and here anyone can see who it was about: the record shows the receiver, the other wallets, the amount and our answer.",
      },
    ],
  },
  {
    id: 'messages',
    title: 'When you write to us',
    rows: [
      {
        label: 'Messages',
        text: 'The contact form and the corner button email us your message, your name and email address if you give them, the address of the page you were on, which browser and system you use, your account if you are signed in, and a code made from your internet address. We do not store messages in our database.',
      },
    ],
  },
  {
    id: 'companies',
    title: 'Who else sees it',
    rows: [
      {
        label: 'Companies that run the site with us',
        text: 'Vercel shows you the site, Render runs our server and Neon holds the database. Cloudflare looks after our web address and passes incoming mail to our mailboxes at Google and Zoho. Resend sends our email. WorkOS signs in AI apps that use our tools. Google Analytics counts visits.',
      },
      {
        label: 'Only when you use it',
        text: 'Jobs you give our worker agents go to a company that runs an AI model. Some paid checks go through a payment service. Some pages load a video or a booking calendar from another company, or read public payment networks and talk to your wallet.',
      },
    ],
  },
  {
    id: 'delete',
    title: 'Ask us, or have it deleted',
    rows: [
      {
        label: 'Asking and deleting',
        text: (
          <>
            To ask what we have about you, or to have it deleted, write to{' '}
            <a
              href={`mailto:${CONTACT.hello}`}
              className="whitespace-nowrap font-medium text-accent underline underline-offset-4 hover:no-underline"
            >
              {CONTACT.hello}
            </a>
            . We can delete what is in our own systems, not what is on a public network.
          </>
        ),
      },
    ],
  },
]

const TERMS: readonly Row[] = [
  { label: 'Checks', text: 'A check is information, not a guarantee or advice. You decide whether to pay.' },
  { label: 'Payments', text: 'A payment on a public network is final. Nobody can call it back, and neither can we.' },
  {
    label: 'Keys',
    text: 'We never hold the keys to your wallet. A test agent can have a wallet that Circle keeps for it, with test money.',
  },
  { label: 'Test money', text: 'Where we say test money, it is not real money.' },
  { label: 'The service', text: 'It can change, and it can be down. Do not use it for anything unlawful.' },
]

const STOPS = [
  { id: 'visit', label: 'Visiting' },
  { id: 'account', label: 'Signing in' },
  { id: 'checks', label: 'Checks and payments' },
  { id: 'messages', label: 'Messages' },
  { id: 'companies', label: 'Other companies' },
  { id: 'delete', label: 'Deleting' },
  { id: 'terms', label: 'Terms' },
] as const

/** White and cream in turn; asking us for something stands on the ground where things are asked. */
const TONE: Record<string, Tone> = { visit: 'cream', account: 'white', checks: 'cream', messages: 'white', companies: 'cream', delete: 'lilac', terms: 'cream' }

/** One floor. A row whose label only repeats its heading does not say it twice. */
function Part({ id, title, rows, children }: Group & { children?: ReactNode }) {
  const list = rows.length > 1
  return (
    <Band id={id} tone={TONE[id]}>
      <Split title={title}>
        <dl className={list ? 'border-t border-border' : undefined}>
          {rows.map((row) => (
            <div key={row.label} className={list ? 'rise border-b border-border py-8' : undefined}>
              <dt className={list ? 'text-sub font-medium' : 'sr-only'}>{row.label}</dt>
              <dd className={list ? 'mt-3 max-w-[68ch] text-body text-foreground/80' : 'rise max-w-[60ch] text-lead text-foreground/85'}>{row.text}</dd>
            </div>
          ))}
        </dl>
        {children}
      </Split>
    </Band>
  )
}

export default function Privacy() {
  usePageMeta({
    title: 'Privacy and terms | A-Identity',
    description:
      'What A-Identity keeps about you, who else sees it, how to have it deleted, and what to expect from a check. One short page, in plain words.',
    canonical: 'https://a-identity.xyz/privacy',
  })

  // /terms, like any link to #privacy or #terms, opens the page on that section.
  useHashScroll()

  return (
    <ThemeScope className="min-h-screen">
      <main>
        <PageStage tone="sand" title="Privacy and terms" lede="What we keep, who else sees it and what you can expect.">
          <p id="privacy" className="text-small text-foreground/80">Last updated {UPDATED}</p>
        </PageStage>
        <StopsNav stops={STOPS} />

        {PRIVACY.map((g) => (
          <Part key={g.id} {...g}>
            {g.id === 'delete' && (
              <Button asChild size="lg" className="mt-8">
                <a href={`mailto:${CONTACT.hello}`}>
                  <Mail size={18} aria-hidden="true" />
                  Write to us
                </a>
              </Button>
            )}
          </Part>
        ))}
        <Part id="terms" title="What you can expect from us" rows={TERMS} />
      </main>
      <SiteFooter call={{ title: 'Something still unclear?', text: 'Write to us. A person on the team reads it.', to: '/contact', label: 'Talk to us', second: { href: '/how-it-works', label: 'See how it works' } }} />
    </ThemeScope>
  )
}
