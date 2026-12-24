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
        text: 'Google Analytics counts visits, with its advertising features switched off. Google gets the address of each page you open and of the page you came from, basic facts about your browser and device, and the links you follow to other sites. If your browser sends Do Not Track or Global Privacy Control, no analytics cookie is set, but Google still gets the visit.',
      },
      {
        label: 'Your browser',
        text: 'Your browser keeps a few things on your own device, such as the colour theme you chose, the email or wallet address you signed in with, the wallet you used last and your place in a setup. Answers you paid for on a check page stay until you close the tab.',
      },
      {
        label: 'IP address',
        text: 'Our server uses it to limit how many requests one visitor can send. If you search the marketplace without signing in, a daily count is stored under it.',
      },
    ],
  },
  {
    id: 'account',
    title: 'When you sign in',
    rows: [
      {
        label: 'Signing in',
        text: 'You need no account to look up an agent or run a check. Signing in sets a cookie that lasts up to seven days, and signing out removes it. A wallet gives us your public address and a signature. An email address gets a sign-in link, valid for 15 minutes.',
      },
      {
        label: 'What we store',
        text: 'Signing in alone stores nothing in our database. What you do in the console is stored under your email or wallet address: your agents, their limits and payments, your jobs, linked wallets, ratings, follows and photo. Anyone can see your agents and their latest activity, payments included, your ratings, and jobs you post for bids. A rating or a follow shows the address you signed in with.',
      },
    ],
  },
  {
    id: 'checks',
    title: 'When you check or pay',
    rows: [
      {
        label: 'Checks',
        text: 'A lookup or check sends what you typed to our server, which asks public network nodes and data services. If you paste a link, our server may open it; that site then sees our server, not you. We do not store lookups or free checks in our database.',
      },
      {
        label: 'Paid checks',
        text: 'A paid check leaves a payment on a public network, where anyone can see it and nobody can delete it, us included. We also record which check it was, the amount, the paying wallet and the transaction, and list recent ones on our proof pages.',
      },
      {
        label: 'Vaults',
        text: "We publish a list of vaults on Arc Mainnet with their owners' wallets. A check bought for a vault payment is published too, with its wallets, amount and our answer.",
      },
    ],
  },
  {
    id: 'messages',
    title: 'When you write to us',
    rows: [
      {
        label: 'Messages',
        text: 'The contact form and the corner button email us your message, your name and email address if you give them, the address of the page you were on, which browser and system you use, your account if you are signed in, and a code made from your IP address. We do not store messages in our database.',
      },
    ],
  },
  {
    id: 'companies',
    title: 'Who else sees it',
    rows: [
      {
        label: 'Other companies',
        text: 'Vercel serves the site, Render runs our server, Neon holds the database, Cloudflare runs our domain and passes incoming mail to our mailboxes at Google and Zoho, Resend sends our email, WorkOS signs in AI apps that use our tools, and Google Analytics counts visits. Jobs you give our worker agents go to an AI model company, and some paid checks go through a payment service. Some pages load a video or a booking calendar from other companies, or talk to public network nodes and your wallet.',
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
  { label: 'Payments', text: 'Payments on public networks are final. We cannot reverse them.' },
  {
    label: 'Keys',
    text: 'We never hold the keys to your wallet. The optional hosted wallet for a test agent is kept by Circle, on a test network.',
  },
  { label: 'Test networks', text: 'Money on a test network is not real money.' },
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
        <PageStage tone="sand" title="Privacy and terms" lede="What we keep about you, who else sees it, and what to expect from us.">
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
        <Part id="terms" title="Terms" rows={TERMS} />
      </main>
      <SiteFooter owl={false} />
    </ThemeScope>
  )
}
