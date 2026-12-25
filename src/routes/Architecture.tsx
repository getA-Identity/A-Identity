import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import VerifyPayFlow from '../components/sections/VerifyPayFlow'
import PartsList from '../components/product/PartsList'
import StationRail from '../components/product/StationRail'
import { Band, BandHead, nth, Split } from '../components/site/Band'
import { CodeBlock } from '../components/site/CodeBlock'
import { Figures } from '../components/site/Figures'
import { Fold, Folds } from '../components/site/Fold'
import { StandingObject } from '../components/site/ObjectPicture'
import PageStage from '../components/site/PageStage'
import { Rail } from '../components/site/Rail'
import { Tag } from '../components/site/Tag'
import { DisplayHeading } from '../components/ui/display'
import { DOCS_URL } from '../lib/brand'
import { usePageMeta } from '../lib/head'

/**
 * /architecture: how one payment goes through the system, for a buyer who wants to know.
 *
 * The page is one picture you can work: a payment with four stations (components/product/
 * StationRail). Under it are seven example payments with their three kinds of ending, what each
 * of the three answers means, and the numbers. The parts, the standards and the shape of a call
 * stand behind the one fold for developers.
 */

/** The shape of one paid call. It names no address and no real agent. */
const CALL = `POST /tools/risk_check  { "agentId": "0x..." }

402  PAYMENT-REQUIRED    eip155:5042, USDC, $0.005
     sign and retry      PAYMENT-SIGNATURE: <signed, no gas>

     resolve identity    ERC-8004, owner verified
     know your agent     KYA revoked, incident
     score               90 / 1000, on our platform

200  DENY                KYA revoked, reputation 90 is below 200`

// Pinned by mcp/src/repo-checks/frontend-stats.test.ts. The test count read 163 and the chain count 2
// while the registry carried seven identity chains, which is the drift class this page is
// otherwise about.
const STATS = [
  { k: '120', v: 'payments of our own', mono: 'a closed record from an earlier network, X Layer' },
  { k: '2949', v: 'automatic tests', mono: 'all passed' },
  { k: '7', v: 'kinds of checks', mono: 'six are paid, one is free' },
  { k: '8', v: 'lists of agents, read live', mono: 'public, three of them on test networks' },
]

/** What each answer means, as every page says it. The exact lines of mcp/src/asp/risk.ts stand in the fold for developers. */
const ANSWERS = [
  { says: 'OK to pay', tag: 'live', text: 'The receiver has a record, and we found nothing against it.' },
  { says: 'Be careful', tag: 'careful', text: 'We know nothing about the receiver, or not enough, or the amount is large. A person should look first. Your rule decides whether the payment waits.' },
  { says: "Don't pay", tag: 'stop', text: 'There is a clear reason to stop. The answer says which.' },
] as const

const link = 'font-medium text-accent underline underline-offset-4 hover:no-underline'

export default function Architecture() {
  usePageMeta({
    title: 'How it is built | A-Identity',
    description: 'One payment goes through four stations: who gets the money, your limits, the payment and the receipt. See what happens at each one, and what can stop it.',
    canonical: 'https://a-identity.xyz/architecture',
  })

  return (
    <ThemeScope className="min-h-screen">
      <main>
        <PageStage tone="violet" title="One payment, four stations." lede="First the check, then the payment. Press a station to see what happens there." prop={{ object: 'agent' }} />

        <Band tone="ink" label="The four stations of a payment">
          <StationRail />
        </Band>

        <VerifyPayFlow />

        <Band tone="white">
          <Split title="What each answer means." lede="We give the answer and the reason. Your rule decides what happens.">
            <dl className="border-t border-border">
              {ANSWERS.map((a, i) => (
                <div key={a.says} className="rise grid gap-x-[var(--gap)] gap-y-3 border-b border-border py-7 sm:grid-cols-[9rem_minmax(0,1fr)]" style={nth(i)}>
                  <dt>
                    <Tag tone={a.tag} className="text-small">
                      {a.says}
                    </Tag>
                  </dt>
                  <dd className="max-w-[56ch] text-body text-foreground/85">{a.text}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-6 max-w-[62ch] text-small text-foreground/80">
              Sometimes we cannot read enough to answer. Then the free check says Could not check. The paid check stays strict: it says Don&apos;t pay, and names that as the reason.
            </p>
          </Split>
        </Band>

        <Band stand>
          <BandHead title="Numbers you can check." lede="Checks are sold one at a time. You see the price before you pay." />
          <Figures label="Numbers you can check" items={STATS.map((s) => ({ value: s.k, label: s.v, note: s.mono }))} />
        </Band>

        <Band tone="ink" stand>
          <div className="grid-12 items-end !gap-y-10">
            <div className="lg:col-span-6 lg:pb-[var(--band)]">
              <DisplayHeading>A person keeps the last word.</DisplayHeading>
              <p className="mt-5 max-w-[46ch] text-lead text-foreground/80">
                You set the limits, and the agent acts inside them. A payment above them waits for you or is turned down. You can stop the agent at any time.
              </p>
            </div>
            <div className="rise max-lg:ml-auto max-lg:w-3/5 lg:col-span-6">
              <StandingObject name="switch" size={0.52} align="right" decorative sizes="(min-width: 1024px) 760px, 150vw" />
            </div>
          </div>
          <Rail height={24} className="rail-bleed" />
        </Band>

        <Band tone="white" size="tight" label="For developers">
          <div data-dev>
            <Folds>
              <Fold title="For developers" className="[&>div]:max-w-none [&>div]:pr-0">
                <div className="grid-12 items-start pb-10">
                  <div className="max-w-[52ch] space-y-4 lg:col-span-5">
                    <p>A buyer calls a paid tool on Arc Mainnet, gets a 402 with the price, pays in USDC without gas, and gets an answer with its reasons. Fixed rules decide it.</p>
                    <p>
                      ALLOW needs a listing in a public registry, a wallet proven to be its own, a score of 500 or more, seven days on our record and a payment of no more than $1,000.
                    </p>
                    <p>
                      A counterparty we hold evidence against gets DENY before any money moves, and so does one where we could not read our record, with reasons that say which. One we know nothing about gets WARN, which holds the payment for a person.
                    </p>
                    <p>
                      You can use it as{' '}
                      <a href={`${DOCS_URL}/developers/sdk`} target="_blank" rel="noopener noreferrer" className={link}>
                        an SDK
                      </a>{' '}
                      or as an MCP server. The 120 payments are x402 settlements, and the 8 networks are the ERC-8004 registries we read.
                    </p>
                  </div>
                  <CodeBlock title="One paid check" note="Example, made-up data. It shows the shape, it is not a recorded run." code={CALL} className="lg:col-span-7" />
                </div>
                <PartsList />
              </Fold>
            </Folds>
          </div>
        </Band>
      </main>
      <SiteFooter call={{ title: 'Put this check in your product.', to: '/contact', label: 'Talk to us', second: { href: '/how-it-works', label: 'See how it works' } }} />
    </ThemeScope>
  )
}
