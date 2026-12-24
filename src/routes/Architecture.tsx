import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import VerifyPayFlow from '../components/sections/VerifyPayFlow'
import StationRail from '../components/product/StationRail'
import { Band, BandHead } from '../components/site/Band'
import { CodeBlock } from '../components/site/CodeBlock'
import { Figures } from '../components/site/Figures'
import { StandingObject } from '../components/site/ObjectPicture'
import PageStage from '../components/site/PageStage'
import { Rail } from '../components/site/Rail'
import { DisplayHeading } from '../components/ui/display'
import { DOCS_URL } from '../lib/brand'
import { usePageMeta } from '../lib/head'

/**
 * /architecture: how one payment goes through the system.
 *
 * The page is one picture you can work: a payment with four stations (components/product/
 * StationRail). Under it is what the same thing looks like to a developer, seven example
 * payments with their three kinds of ending, and the numbers, each of which can be checked.
 */

/** The shape of one paid call. It names no address and no real agent. */
const CALL = `POST /tools/risk_check  { "agentId": "0x..." }

402  PAYMENT-REQUIRED    eip155:5042, USDC, $0.005
     sign and retry      PAYMENT-SIGNATURE: <signed, no gas>

     resolve identity    ERC-8004, owner verified
     know your agent     KYA revoked, incident
     score               90 / 1000, on our platform

200  DENY                KYA revoked, reputation 90 is below 200`

// Pinned by mcp/src/frontend-stats.test.ts. The test count read 163 and the chain count 2
// while the registry carried seven identity chains, which is the drift class this page is
// otherwise about.
const STATS = [
  { k: '120', v: 'real x402 settlements', mono: 'on X Layer, a fixed record' },
  { k: '2853', v: 'unit tests, green', mono: 'the same result on every run' },
  { k: '7', v: 'services, one free', mono: '$0 to $0.01 a call' },
  { k: '8', v: 'chains read live', mono: 'ERC-8004 registries' },
]

const link = 'font-medium text-accent underline underline-offset-4 hover:no-underline'

export default function Architecture() {
  usePageMeta({
    title: 'Architecture · A-Identity',
    description:
      'How the system fits together: ERC-8004 identity, three layers of spend enforcement, the payment rails an agent can settle on, and cross-chain USDC underneath.',
    canonical: 'https://a-identity.xyz/architecture',
  })

  return (
    <ThemeScope className="min-h-screen">
      <main>
        <PageStage tone="violet" title="One payment, four stations." lede="Verify first, then pay. Press a station to see what happens there." prop={{ object: 'agent' }} />

        <Band tone="ink" label="The four stations of a payment">
          <StationRail />
        </Band>

        <Band tone="white">
          <div className="grid-12 items-center">
            <div className="lg:col-span-5">
              <DisplayHeading>What a developer sees.</DisplayHeading>
              <div className="mt-6 max-w-[52ch] space-y-4 text-body text-foreground/80">
                <p>A buyer calls a paid tool on Arc Mainnet, gets a 402 with the price, pays in USDC without gas, and gets an answer with its reasons. Fixed rules decide it.</p>
                <p>
                  A counterparty we hold evidence against is denied before any money moves, and so is one where we could not read our record, with reasons that say which. One we know nothing about gets WARN, which holds the payment for a person.
                </p>
                <p>
                  You can use it as{' '}
                  <a href={`${DOCS_URL}/developers/sdk`} target="_blank" rel="noopener noreferrer" className={link}>
                    an SDK
                  </a>{' '}
                  or as an MCP server.
                </p>
              </div>
            </div>
            <CodeBlock title="One paid check" note="Example, made-up data. It shows the shape, it is not a recorded run." code={CALL} className="rise lg:col-span-7" />
          </div>
        </Band>

        <VerifyPayFlow />

        <Band stand>
          <BandHead title="Numbers you can check." lede="The check is sold per call, as six paid tools and one free one, so any agent can put it in front of its own payments." />
          <Figures label="Numbers you can check" items={STATS.map((s) => ({ value: s.k, label: s.v, note: s.mono }))} />
        </Band>

        <Band tone="ink" stand>
          <div className="grid-12 items-end !gap-y-10">
            <div className="lg:col-span-6 lg:pb-[var(--band)]">
              <DisplayHeading>A person keeps the last word.</DisplayHeading>
              <p className="mt-5 max-w-[46ch] text-lead text-foreground/80">
                Anything that holds a key, deploys a contract or moves real value waits for a person. Agents act inside the limits you set.
              </p>
            </div>
            <div className="rise max-lg:ml-auto max-lg:w-3/5 lg:col-span-6">
              <StandingObject name="switch" size={0.52} align="right" decorative sizes="(min-width: 1024px) 760px, 150vw" />
            </div>
          </div>
          <Rail height={24} className="rail-bleed" />
        </Band>
      </main>
      <SiteFooter call={{ title: 'See it on a real agent.', text: 'Live reads, free, no account.', to: '/explorer', label: 'Look one up' }} />
    </ThemeScope>
  )
}
