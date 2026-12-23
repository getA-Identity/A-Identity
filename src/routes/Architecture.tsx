import SiteHeader from '../components/site/SiteHeader'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import VerifyPayFlow from '../components/sections/VerifyPayFlow'
import StationRail from '../components/product/StationRail'
import { CodeBlock } from '../components/site/CodeBlock'
import { Figures } from '../components/site/Figures'
import { ObjectPicture } from '../components/site/ObjectPicture'
import { DisplayHeading, Lede } from '../components/ui/display'
import { SectionShell } from '../components/ui/section'
import { DOCS_URL } from '../lib/brand'
import { usePageMeta } from '../lib/head'

/**
 * /architecture: how one payment goes through the system.
 *
 * The page is one picture you can work: a payment with four stations (components/product/
 * StationRail). Under it is what the same thing looks like to a developer, six example endings,
 * and the numbers, each of which can be checked.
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

const link = 'font-medium text-accent underline underline-offset-4 hover:no-underline dark:text-[#b79cff]'

export default function Architecture() {
  usePageMeta({
    title: 'Architecture · A-Identity',
    description:
      'How the system fits together: ERC-8004 identity, three layers of spend enforcement, the payment rails an agent can settle on, and cross-chain USDC underneath.',
    canonical: 'https://a-identity.xyz/architecture',
  })

  return (
    <ThemeScope className="min-h-screen">
      <SiteHeader />
      <main>
        <section className="relative w-full overflow-x-clip bg-background pb-16 sm:pb-24">
          <div className="mx-auto max-w-[1224px] px-5 pb-6 pt-12 sm:px-8 sm:pt-16 lg:pb-9">
            <DisplayHeading size="display">One payment, four stations.</DisplayHeading>
            <Lede className="mt-5">Verify first, then pay. Press a station to see what happens there.</Lede>
          </div>
          <StationRail />
        </section>

        <SectionShell surface="card">
          <div className="grid items-start gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
            <div>
              <DisplayHeading>What a developer sees.</DisplayHeading>
              <div className="mt-5 max-w-[56ch] space-y-4 text-[17px] leading-relaxed text-foreground/80">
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
            <CodeBlock title="One paid check" note="Example, made-up data. It shows the shape, it is not a recorded run." code={CALL} />
          </div>
        </SectionShell>

        <SectionShell>
          <DisplayHeading>Some go through. Some stop here.</DisplayHeading>
          <Lede className="mt-4">Every payment ends in one of two ways, and each carries its reason.</Lede>
          <VerifyPayFlow className="mt-10" />
        </SectionShell>

        <SectionShell className="pt-0 sm:pt-0">
          <DisplayHeading>Numbers you can check.</DisplayHeading>
          <Lede className="mt-4">The check is sold per call, as six paid tools and one free one, so any agent can put it in front of its own payments.</Lede>
          <Figures className="mt-12" label="Numbers you can check" items={STATS.map((s) => ({ value: s.k, label: s.v, note: s.mono }))} />
        </SectionShell>

        <SectionShell size="tight" className="pb-0 sm:pb-0">
          <div className="grid items-center overflow-hidden rounded-[32px] bg-ink text-cream sm:rounded-[40px] md:grid-cols-[1.1fr_1fr]">
            <div className="relative z-10 px-7 pt-9 sm:px-12 sm:pt-12 md:pb-12">
              <h2 className="max-w-[14ch] text-[clamp(1.875rem,1.35rem+2.1vw,3rem)] font-semibold leading-[1.06] tracking-[-0.03em]">A person keeps the last word.</h2>
              <p className="mt-5 max-w-[42ch] text-[17px] leading-relaxed text-cream/85">
                Anything that holds a key, deploys a contract or moves real value waits for a person. Agents act inside the limits you set.
              </p>
            </div>
            <ObjectPicture name="switch" decorative sizes="(min-width: 768px) 560px, 92vw" className="scale-[1.08]" />
          </div>
        </SectionShell>
      </main>
      <SiteFooter call={{ title: 'See it on a real agent.', text: 'Live reads, free, no account.', to: '/explorer', label: 'Look one up' }} />
    </ThemeScope>
  )
}
