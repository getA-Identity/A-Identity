import type { ReactNode } from 'react'
import PageHeader from '../components/PageHeader'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import { DisplayHeading } from '../components/ui/display'
import { useHashScroll } from '../hooks/useHashScroll'
import { CONTACT } from '../lib/brand'
import { usePageMeta } from '../lib/head'

/**
 * /privacy: what we keep about a visitor, who else sees it, and the terms, on one short page.
 * /terms leads to its second half.
 *
 * Every sentence states what the code does today. So a change to what we send, store or show
 * (lib/analytics.ts, the sign-in, the checks, the forms, a new company behind the site) changes
 * the sentence here too, and the date with it.
 */

const UPDATED = '20 December 2026'

type Row = { label: string; text: ReactNode }

const PRIVACY: readonly Row[] = [
  {
    label: 'Visits',
    text: 'Google Analytics counts visits, with its advertising features switched off. Google gets the address of each page you open and of the page you came from, basic facts about your browser and device, and the links you follow to other sites. On a check or lookup page, that address can include what was typed. If your browser sends Do Not Track or Global Privacy Control, no analytics cookie is set, but Google still gets the visit.',
  },
  {
    label: 'Signing in',
    text: 'You need no account to look up an agent or run a check. Signing in sets a cookie that lasts up to seven days, and signing out removes it. A wallet gives us your public address and a signature. An email address gets a sign-in link, valid for 15 minutes.',
  },
  {
    label: 'What we store',
    text: 'Signing in alone stores nothing in our database. What you do in the console is stored under your email or wallet address: your agents, their limits and payments, your jobs, linked wallets, ratings, follows and photo. Anyone can see your agents and their latest activity, payments included, your ratings, and jobs you post for bids. A rating or a follow shows the address you signed in with.',
  },
  {
    label: 'Your browser',
    text: 'Your browser keeps a few things on your own device, such as light or dark mode, the email or wallet address you signed in with, the wallet you used last and your place in a setup. Answers you paid for on a check page stay until you close the tab.',
  },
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
  {
    label: 'Messages',
    text: 'The contact, feedback and connect forms and the corner button email us your message, your name and email address if you give them, the address of the page you were on, which browser and system you use, your account if you are signed in, and a code made from your IP address. We do not store messages in our database.',
  },
  {
    label: 'IP address',
    text: 'Our server uses it to limit how many requests one visitor can send. If you search the marketplace without signing in, a daily count is stored under it.',
  },
  {
    label: 'Other companies',
    text: 'Vercel serves the site, Render runs our server, Neon holds the database, Cloudflare runs our domain and passes incoming mail to our mailboxes at Google and Zoho, Resend sends our email, WorkOS signs in AI apps that use our tools, and Google Analytics counts visits. Jobs you give our worker agents go to an AI model company, and some paid checks go through a payment service. Some pages load a video, a 3D viewer or a booking calendar from other companies, or talk to public network nodes and your wallet.',
  },
  {
    label: 'Asking and deleting',
    text: (
      <>
        To ask what we have about you, or to have it deleted, write to{' '}
        <a
          href={`mailto:${CONTACT.hello}`}
          className="font-semibold text-foreground underline decoration-accent decoration-2 underline-offset-4"
        >
          {CONTACT.hello}
        </a>
        . We can delete what is in our own systems, not what is on a public network.
      </>
    ),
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

function Rows({ id, title, rows }: { id: string; title: string; rows: readonly Row[] }) {
  return (
    // The id is on the heading, not the section: index.css gives every section with an id a
    // 1.5rem scroll margin, which would leave the heading under the sticky header.
    <section aria-labelledby={id} className="mt-8">
      <DisplayHeading as="h2" size="sub" id={id} className="scroll-mt-24">
        {title}
      </DisplayHeading>
      <dl className="mt-4 divide-y divide-border border-y border-border">
        {rows.map((row) => (
          <div key={row.label} className="grid gap-1 py-2.5 sm:grid-cols-[10rem_1fr] sm:gap-6">
            <dt className="text-[15px] font-semibold leading-[1.55] text-foreground">{row.label}</dt>
            <dd className="text-[15px] leading-[1.55] text-foreground/70">{row.text}</dd>
          </div>
        ))}
      </dl>
    </section>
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
    <ThemeScope surface="background" className="w-full" style={{ fontFamily: 'var(--font-body)' }}>
      <PageHeader />

      <main className="mx-auto w-full max-w-[860px] px-5 pb-16 pt-10 sm:px-8 sm:pb-20 sm:pt-12">
        <DisplayHeading as="h1">Privacy and terms</DisplayHeading>
        <p className="mt-4 max-w-[56ch] text-lg leading-relaxed text-foreground/70">
          What we keep about you, who else sees it, and what to expect from us.
        </p>
        <p className="mt-2 text-sm text-foreground/60">Last updated {UPDATED}</p>

        <Rows id="privacy" title="Privacy" rows={PRIVACY} />
        <Rows id="terms" title="Terms" rows={TERMS} />
      </main>

      <SiteFooter />
    </ThemeScope>
  )
}
