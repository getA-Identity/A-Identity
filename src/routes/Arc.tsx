import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import ArcTry from '../components/arc/ArcTry'
import PayRails from '../components/arc/PayRails'
import Plainly from '../components/network/Plainly'
import SiteFooter from '../components/sections/SiteFooter'
import { CodeBlock } from '../components/site/CodeBlock'
import { Fold, Folds } from '../components/site/Fold'
import { Notice } from '../components/site/Notice'
import PageStage from '../components/site/PageStage'
import { Ring } from '../components/site/Ring'
import { Block, Shelf } from '../components/site/Shelf'
import SiteHeader from '../components/site/SiteHeader'
import ThemeScope from '../components/ThemeScope'
import { Button } from '../components/ui/button'
import { DisplayHeading, Lede } from '../components/ui/display'
import { SectionShell } from '../components/ui/section'
import { CHAIN_BY_ID } from '../lib/chains'
import { usePageMeta } from '../lib/head'
import { sumPaidChecks, type ByNetwork, type PaidChecks } from '../lib/paidChecks'
import { getJson } from '../lib/rail'
import '../styles/arc.css'

/**
 * /arc: Arc Mainnet, the day it opened and every day after.
 *
 * The page leads with what already exists on the network rather than with what could: the
 * agent we minted, the vault that held real USDC until we retired it on 2026-11-11, and both
 * payment rails with their receipts.
 * Every number and every receipt is read from the backend (the proof ledger and the two
 * rails' own proof endpoints), so nothing here is typed by hand and nothing goes stale
 * without the page noticing. What still runs on Arc testnet is said on the page, not hidden.
 *
 * Agent #0 is worded to stay true and to be checked: it is the first token this one registry
 * minted. The page never says "the first agent on Arc", because agents can exist on Arc outside
 * this registry and we cannot count those.
 */

const ARC = CHAIN_BY_ID['arc-mainnet']
const NETWORK = ARC.caip2
const REGISTRY = ARC.registries.identity ?? ''

type Artifact = { kind: string; label: string; txHash: string; blockNumber?: number; explorerUrl: string | null }
type Live = { reachable: boolean; blockNumber?: string; matchesLedger?: boolean }
type ProofNetwork = { chain: string; status: string; agent?: { tokenId: string; owner?: string }; artifactsLinked: Artifact[]; live?: Live }
type ProofRail = { networks: ProofNetwork[] }
type GatewayStatus = { prices?: Record<string, number> }
type DirectStatus = { configured?: boolean; price?: { settlementFeeUsd: number } }

/** Our agent on Arc Mainnet, by its CAIP id, so the read cannot land on another chain. */
const MAINNET_AGENT = `${NETWORK}:8004/0`

/**
 * The page is about Arc Mainnet, so the check that runs first is our Arc Mainnet agent: a live
 * read of the mainnet registry. It is also the honest demo of a brand-new identity: it resolves
 * on-chain and gets "not enough history yet", because with no KYA and no settlement history we
 * do not know how it behaves, and that is not the same as knowing it is bad. Meridian walks the
 * full pipeline, but it lives on Arc testnet, and its label says so.
 */
const ARC_EXAMPLES = [
  { label: 'Arc Mainnet #0', q: MAINNET_AGENT },
  // The bare token id on purpose: it is what reaches Meridian's platform record (KYA and
  // settlement history), while its CAIP id reads only the bare on-chain identity.
  { label: 'Meridian (Arc testnet)', q: '849980' },
]

const MCP_COMMAND = 'claude mcp add a-identity \\\n  --transport http https://a-identity.xyz/mcp'

const PAY_SNIPPET = `# Ask for a paid verdict on our Arc Mainnet agent. The 402 that
# answers carries the exact price, asset and GatewayWalletBatched
# domain in its PAYMENT-REQUIRED header.
curl -i -X POST https://a-identity.xyz/api/x402/gateway/tools/risk_check \\
  -H 'content-type: application/json' \\
  -d '{"agentId":"${MAINNET_AGENT}"}'

# Sign it from your Circle Gateway balance on Arc and send it back
# in PAYMENT-SIGNATURE. No gas on either side.`

const short = (a: string) => `${a.slice(0, 6)}...${a.slice(-4)}`

function useArcData() {
  const [proof, setProof] = useState<ProofNetwork | null>(null)
  const [paidChecks, setPaidChecks] = useState<PaidChecks | null>(null)
  const [gatewayPrices, setGatewayPrices] = useState<Record<string, number> | null>(null)
  const [directFee, setDirectFee] = useState<number | null>(null)
  // A read that came back empty is said in words; it never becomes a zero or an endless wait.
  const [failed, setFailed] = useState({ proof: false, checks: false, gateway: false, direct: false })

  useEffect(() => {
    let alive = true
    const miss = (what: 'proof' | 'checks' | 'gateway' | 'direct') => setFailed((f) => ({ ...f, [what]: true }))
    void getJson<ProofRail>('/api/proof/arc').then((r) => {
      if (!alive) return
      const net = r?.networks.find((n) => n.chain === ARC.id) ?? null
      if (net) setProof(net)
      else miss('proof')
    })
    // Paid checks on Arc Mainnet from BOTH rails, each read from its own ledger and
    // summed only for this one network, never across chains. /proof/arc sums the same
    // two ledgers with the same helper, so the two pages report the same payments.
    void Promise.all([
      getJson<{ byNetwork?: ByNetwork }>('/api/x402/gateway/proof'),
      getJson<{ byNetwork?: ByNetwork }>('/api/facilitator/proof'),
    ]).then(([gateway, direct]) => {
      if (!alive) return
      const sum = sumPaidChecks([gateway, direct], new Set([NETWORK]))
      if (sum) setPaidChecks(sum)
      else miss('checks')
    })
    void getJson<GatewayStatus>('/api/x402/gateway/status').then((s) => {
      if (!alive) return
      if (s?.prices) setGatewayPrices(s.prices)
      else miss('gateway')
    })
    void getJson<DirectStatus>(`/api/facilitator/status?network=${NETWORK}`).then((s) => {
      if (!alive) return
      if (s?.configured && s.price) setDirectFee(s.price.settlementFeeUsd)
      else miss('direct')
    })
    return () => {
      alive = false
    }
  }, [])

  return { proof, paidChecks, gatewayPrices, directFee, failed }
}

/** The first artifact of a kind whose label matches, so a block links its own receipt. */
function receipt(proof: ProofNetwork | null, kind: string, match?: RegExp): Artifact | undefined {
  return proof?.artifactsLinked.find((a) => a.kind === kind && (!match || match.test(a.label)))
}

/** The receipt of one block: its transaction on Arc's explorer, named by the start of its hash. */
function Receipt({ artifact, label, failed }: { artifact?: Artifact; label: string; failed: boolean }) {
  if (!artifact?.explorerUrl) {
    return failed ? (
      <Link to="/proof/arc" className="inline-flex min-h-11 items-center text-[15px] font-medium underline underline-offset-4">
        Receipt not read here. See the ledger
      </Link>
    ) : (
      <span className="flex min-h-11 items-center">
        <span aria-label="Reading the receipt" className="h-4 w-40 animate-pulse rounded bg-current opacity-15 motion-reduce:animate-none" />
      </span>
    )
  }
  return (
    <a
      href={artifact.explorerUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-md text-[15px] font-medium underline decoration-current/40 underline-offset-4 transition-colors duration-150 hover:decoration-current focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      {label} <span className="font-mono text-sm">{artifact.txHash.slice(0, 10)}</span> <ArrowUpRight size={15} aria-hidden="true" />
    </a>
  )
}

/**
 * Our agent, in the round window: the one frame that means "we are looking at this". The ring's
 * picture is flat at the foot, a little above its own edge, so it is lowered onto the rail.
 */
function AgentWindow() {
  return (
    <Ring sizes="400px" className="-mb-[13px] w-[270px] sm:-mb-[16px] sm:w-[330px] lg:-mb-[19px] lg:w-[400px]">
      <span className="flex h-full flex-col items-center justify-center text-cream">
        <span className="text-[17px] font-medium text-cream/85">Our agent</span>
        <span className="text-[92px] font-semibold leading-[1.02] tracking-[-0.05em] sm:text-[116px] lg:text-[144px]">#0</span>
        <span className="mt-1 text-[15px] text-cream/85">on Arc Mainnet</span>
      </span>
    </Ring>
  )
}

/** What the registry itself says about token #0, read on every visit. */
function Passport({ proof, failed }: { proof: ProofNetwork | null; failed: boolean }) {
  const verified = Boolean(proof?.live?.reachable && proof.live.matchesLedger)
  // The ledger's owner is shown only while ownerOf(0) agrees with it, so a token that has moved
  // is never shown under an address that no longer holds it.
  const owner = verified ? proof?.agent?.owner : undefined
  const unread = failed || (proof && !verified)
  const facts: { name: string; says: ReactNode }[] = [
    { name: 'Held by', says: owner ? <>A-Identity, <span className="font-mono text-[0.94em]">{short(owner)}</span></> : 'A-Identity' },
    { name: 'Registry', says: <>ERC-8004, <span className="font-mono text-[0.94em]">{REGISTRY ? short(REGISTRY) : ''}</span></> },
    { name: 'Network', says: <span className="font-mono text-[0.94em]">{NETWORK}</span> },
    { name: 'Checked', says: verified ? `Live, at block ${Number(proof?.live?.blockNumber ?? 0).toLocaleString('en-US')}` : unread ? 'The registry did not answer just now' : 'Reading the registry' },
  ]
  return (
    <dl aria-label="Agent #0 on the registry" className="mx-auto grid max-w-[1224px] grid-cols-2 gap-x-6 gap-y-5 px-5 pb-6 sm:px-8 lg:grid-cols-4">
      {facts.map((f) => (
        <div key={f.name}>
          <dt className="text-[15px] text-foreground/75">{f.name}</dt>
          <dd className="mt-0.5 text-[16px] font-medium leading-snug">{f.says}</dd>
        </div>
      ))}
    </dl>
  )
}

function WhatRuns({ proof, paidChecks, failed }: { proof: ProofNetwork | null; paidChecks: PaidChecks | null; failed: { proof: boolean; checks: boolean } }) {
  // One sentence on who paid, so our own test payments are never read as demand.
  const said = paidChecks?.split
    ? `paid checks settled in production: ${paidChecks.split.internal} from our own wallets, ${paidChecks.split.external} from other wallets`
    : 'paid checks settled in production'
  return (
    <>
      <Shelf cols={2} label="What runs on Arc Mainnet" className="xl:grid-cols-[1.32fr_1fr_1fr_1fr]">
        <Block tone="ink" height="tall" object="record">
          <p className="text-[clamp(3.25rem,2.4rem+2.6vw,5rem)] font-semibold leading-none tracking-[-0.045em]">
            {paidChecks ? (
              paidChecks.count
            ) : failed.checks ? (
              <span className="text-[22px] tracking-[-0.02em]">No answer from the log</span>
            ) : (
              <span aria-label="Reading the log" className="block h-[0.8em] w-[2.2ch] animate-pulse rounded-lg bg-current opacity-15 motion-reduce:animate-none" />
            )}
          </p>
          <p className="mt-4 text-[17px] leading-snug text-cream/85">{said}.</p>
          <div className="mt-3">
            <Receipt artifact={receipt(proof, 'settlement', /Gateway/)} label="One of them" failed={failed.proof} />
          </div>
        </Block>
        <Block tone="card" height="low" title="An identity" text="Agent #0 is the first token this ERC-8004 registry minted, the day Arc Mainnet opened. Base and Arbitrum One use the same registry.">
          <Receipt artifact={receipt(proof, 'mint')} label="The mint" failed={failed.proof} />
        </Block>
        <Block tone="card" height="mid" title="A reputation anyone can check" text="We wrote the agent's score to the shared reputation registry, so a caller can verify it instead of trusting us.">
          <Receipt artifact={receipt(proof, 'attestation')} label="The score" failed={failed.proof} />
        </Block>
        <Block tone="sand" height="low" title="A budget the contract kept" text={<span className="text-ink/80">A vault paid real USDC under a $1 daily cap and refused what went over its limit. Emptied and retired on 2026-11-11.</span>}>
          <Receipt artifact={receipt(proof, 'settlement', /vault/i)} label="Paid" failed={failed.proof} />
          <br />
          <Receipt artifact={receipt(proof, 'settlement', /refused by the contract/i)} label="Refused" failed={failed.proof} />
        </Block>
      </Shelf>
      {failed.proof && (
        <Notice tone="careful" className="mt-10" title="The live ledger could not be read right now.">
          Every receipt is still at <Link to="/proof/arc" className="font-medium underline underline-offset-4">/proof/arc</Link>.
        </Notice>
      )}
      <Folds className="mt-14">
        <Fold title="What happened to the vault" size="sm">
          <p>
            The spend vault held real USDC under a $1 daily cap that the contract enforced on chain. It paid inside its policy. On launch day a payment over its limit came back as AboveAutoApprove in simulation, with nothing broadcast. On 2026-11-01 a 0.50 payment was mined and the contract reverted it on chain with the same error (tx 0x134de0b2...).
          </p>
          <p className="mt-3">
            On 2026-11-11 the founder emptied the vault and it is retired: its owner is the former operating wallet, an address A-Identity retired that day, and the contract has no owner transfer.
          </p>
          <p className="mt-2 text-foreground">
            <Receipt artifact={receipt(proof, 'deploy')} label="The deploy" failed={failed.proof} />
          </p>
        </Fold>
        <Fold title="How the paid checks settle" size="sm">
          <p>Circle Gateway nanopayments and our own EIP-3009 rail both settled here, so two payment rails are live, both in USDC. Neither asks the buyer for gas, and on Arc the gas is USDC too.</p>
        </Fold>
      </Folds>
    </>
  )
}

const PLAINLY = [
  'The first payments on Arc Mainnet were ours, bought from ourselves, and the ledger labels them internal.',
  'Escrow and KYA anchoring still run on Arc testnet. Arc Mainnet has the ERC-8004 ValidationRegistry too, but we have not wired it.',
  "Every receipt opens on Arc's public explorer in a browser, no sign-in. Only the explorer's JSON API turns scripts away with a bot check.",
  'Every claim on this page links to its transaction, and the full ledger is one click away.',
  'We build on Arc. That does not mean the network or its makers endorse us.',
]

export default function Arc() {
  usePageMeta({
    title: 'A-Identity is live on Arc Mainnet | Trust before your agent pays',
    description:
      'Arc Mainnet opened on 2026-09-16 and A-Identity went live on it the same day: an agent on the canonical ERC-8004 registry, a spend vault that held real USDC until 2026-11-11, and trust checks paid in USDC through Circle Gateway nanopayments.',
    canonical: 'https://a-identity.xyz/arc',
  })

  const { proof, paidChecks, gatewayPrices, directFee, failed } = useArcData()

  return (
    <ThemeScope className="min-h-screen">
      <SiteHeader />
      <main>
        <PageStage
          above={
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[17px] font-medium">
              <img src="/chains/arc.svg" width={28} height={28} alt="" aria-hidden="true" className="h-7 w-7 dark:h-8 dark:w-8 dark:rounded-lg dark:bg-white dark:p-1" />
              Arc Mainnet
              <span className="font-normal text-foreground/75">live since 16 September 2026</span>
            </p>
          }
          title="Know who you pay on Arc."
          lede="Your agent asks us about a payee before it pays. It pays for the answer in USDC, and it needs no gas."
          prop={{ node: <AgentWindow /> }}
        >
          <div className="flex flex-wrap items-center gap-3">
            <Button asChild size="lg">
              <a href="#try">Check an agent</a>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <Link to="/proof/arc">Every receipt</Link>
            </Button>
          </div>
        </PageStage>
        <Passport proof={proof} failed={failed.proof} />

        <SectionShell id="running">
          <DisplayHeading>Already running on Arc.</DisplayHeading>
          <Lede className="mt-4">Not a plan. Each of these is a transaction on Arc Mainnet you can open.</Lede>
          <div className="mt-10 sm:mt-14">
            <WhatRuns proof={proof} paidChecks={paidChecks} failed={failed} />
          </div>
        </SectionShell>

        <SectionShell id="try">
          <ArcTry examples={ARC_EXAMPLES} footnote="This one is free. On Arc your agent pays $0.005 in USDC for the full ALLOW, WARN or DENY verdict (risk_check), or $0.001 for an identity check alone." />
        </SectionShell>

        <SectionShell id="pay">
          <DisplayHeading>Two ways to pay for an answer.</DisplayHeading>
          <Lede className="mt-4">Same question, same answer, both in USDC. One costs less, the other needs no preparation.</Lede>
          <div className="mt-10">
            <PayRails gatewayPrices={gatewayPrices} directFee={directFee} failed={failed} />
          </div>
        </SectionShell>

        <SectionShell id="add">
          <DisplayHeading>Add it to your agent.</DisplayHeading>
          <Lede className="mt-4">Free reads in one line. A paid verdict when your agent is about to move money.</Lede>
          <ul className="shelf mt-10 lg:grid-cols-[0.8fr_1.2fr]">
            <li className="min-w-0">
              <CodeBlock stands title="Claude, Cursor, any MCP client" note="One command, free tools" code={MCP_COMMAND} />
            </li>
            <li className="min-w-0">
              <CodeBlock stands title="Any HTTP client" note="A paid check over x402, on Arc Mainnet" code={PAY_SNIPPET} />
            </li>
          </ul>
        </SectionShell>

        <SectionShell id="plainly" className="pb-28">
          <Plainly items={PLAINLY.map((t) => ({ key: t, says: t }))} link={{ to: '/explorer', label: 'Browse all agents' }} />
        </SectionShell>
      </main>
      <SiteFooter
        call={{
          title: 'Do not take our word for it.',
          text: 'Every transaction we claim on Arc, in one list.',
          to: '/proof/arc',
          label: 'See receipts',
        }}
      />
    </ThemeScope>
  )
}
