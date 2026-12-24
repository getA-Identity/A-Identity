import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import ArcTry from '../components/arc/ArcTry'
import PayRails from '../components/arc/PayRails'
import Plainly from '../components/network/Plainly'
import SiteFooter from '../components/sections/SiteFooter'
import { Band, BandHead } from '../components/site/Band'
import { CodeBlock } from '../components/site/CodeBlock'
import { Figures, type Figure } from '../components/site/Figures'
import { Fold, Folds } from '../components/site/Fold'
import { Notice } from '../components/site/Notice'
import PageStage from '../components/site/PageStage'
import { Ring } from '../components/site/Ring'
import { Block, Shelf } from '../components/site/Shelf'
import StopsNav, { type PageStop } from '../components/site/StopsNav'
import ThemeScope from '../components/ThemeScope'
import ChainLogo from '../components/app/ChainLogo'
import { Button } from '../components/ui/button'
import { DisplayHeading, Lede } from '../components/ui/display'
import { CHAIN_BY_ID } from '../lib/chains'
import { usePageMeta } from '../lib/head'
import { sumPaidChecks, type ByNetwork, type PaidChecks } from '../lib/paidChecks'
import { isList, isNum, isObj, isStr, maybe, readShape } from '../lib/shape'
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
type PaidLog = { byNetwork: ByNetwork }
type GatewayStatus = { prices: Record<string, number> }
type DirectStatus = { price: { settlementFeeUsd: number } }

/** How long after a failed read the page asks again. */
const AGAIN_MS = 30_000

const isProofRail = (v: unknown) =>
  isObj(v) &&
  isList(v.networks, (n) => isObj(n) && isList(n.artifactsLinked, (a) => isObj(a) && isStr(a.kind) && isStr(a.label) && isStr(a.txHash)) && maybe(n.agent, isObj) && maybe(n.live, isObj)) &&
  (v.networks as { chain?: unknown }[]).some((n) => n.chain === ARC.id)
const isPaidLog = (v: unknown) => isObj(v) && isObj(v.byNetwork) && Object.values(v.byNetwork).every((n) => isObj(n) && isNum(n.count) && isNum(n.usd))
const isGatewayStatus = (v: unknown) => isObj(v) && isObj(v.prices) && isNum(v.prices.risk_check) && Object.values(v.prices).every(isNum)
const isDirectStatus = (v: unknown) => isObj(v) && v.configured === true && isObj(v.price) && isNum(v.price.settlementFeeUsd)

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
  { label: 'Our agent #0 on Arc', q: MAINNET_AGENT },
  // The bare token id on purpose: it is what reaches Meridian's platform record (KYA and
  // settlement history), while its CAIP id reads only the bare on-chain identity.
  { label: 'Meridian (test money)', q: '849980' },
]

const MCP_COMMAND = 'claude mcp add a-identity \\\n  --transport http https://a-identity.xyz/mcp'

const PAY_SNIPPET = `# Ask for a paid verdict on our Arc Mainnet agent. The 402 that
# answers carries the exact price, asset and GatewayWalletBatched
# domain in its PAYMENT-REQUIRED header.
curl -i -X POST \\
  https://a-identity.xyz/api/x402/gateway/tools/risk_check \\
  -H 'content-type: application/json' \\
  -d '{"agentId":"${MAINNET_AGENT}"}'

# Sign it from your Circle Gateway balance on Arc and send it back
# in PAYMENT-SIGNATURE. No gas on either side.`

const STOPS: readonly PageStop[] = [
  { id: 'running', label: 'What is used' },
  { id: 'try', label: 'Try it' },
  { id: 'pay', label: 'Prices' },
  { id: 'add', label: 'Add it' },
  { id: 'plainly', label: 'Not ready yet' },
]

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
    const timers = new Set<number>()
    // Each read stands alone. One that failed is asked again until it answers, and its answer
    // then takes the place of the words that said there was none.
    const ask = <T,>(what: keyof typeof failed, read: () => Promise<T>, keep: (value: T) => void) => {
      const go = () => {
        read()
          .then((value) => {
            if (!alive) return
            keep(value)
            setFailed((f) => (f[what] ? { ...f, [what]: false } : f))
          })
          .catch(() => {
            if (!alive) return
            setFailed((f) => ({ ...f, [what]: true }))
            const id = window.setTimeout(() => {
              timers.delete(id)
              go()
            }, AGAIN_MS)
            timers.add(id)
          })
      }
      go()
    }
    ask('proof', () => readShape<ProofRail>('/api/proof/arc', isProofRail), (r) => setProof(r.networks.find((n) => n.chain === ARC.id) ?? null))
    // Paid checks on Arc Mainnet from BOTH rails, each read from its own ledger and
    // summed only for this one network, never across chains. /proof/arc sums the same
    // two ledgers with the same helper, so the two pages report the same payments. One
    // ledger alone would be a smaller number with nothing to say so, so both have to answer.
    ask(
      'checks',
      () => Promise.all([readShape<PaidLog>('/api/x402/gateway/proof', isPaidLog), readShape<PaidLog>('/api/facilitator/proof', isPaidLog)]),
      (logs) => setPaidChecks(sumPaidChecks(logs, new Set([NETWORK]))),
    )
    ask('gateway', () => readShape<GatewayStatus>('/api/x402/gateway/status', isGatewayStatus), (s) => setGatewayPrices(s.prices))
    ask('direct', () => readShape<DirectStatus>(`/api/facilitator/status?network=${NETWORK}`, isDirectStatus), (s) => setDirectFee(s.price.settlementFeeUsd))
    return () => {
      alive = false
      timers.forEach((id) => window.clearTimeout(id))
    }
  }, [])

  return { proof, paidChecks, gatewayPrices, directFee, failed }
}

/** The first artifact of a kind whose label matches, so a block links its own receipt. */
function receipt(proof: ProofNetwork | null, kind: string, match?: RegExp): Artifact | undefined {
  return proof?.artifactsLinked.find((a) => a.kind === kind && (!match || match.test(a.label)))
}

/** The receipt of one block, on Arc's public record. The start of its number is shown only to developers. */
function Receipt({ artifact, label, failed, digits = 0 }: { artifact?: Artifact; label: string; failed: boolean; digits?: number }) {
  if (!artifact?.explorerUrl) {
    return failed ? (
      <Link to="/proof/arc" className="inline-flex min-h-11 items-center text-small font-medium underline underline-offset-4">
        See the full list instead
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
      className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-md text-small font-medium underline decoration-current/40 underline-offset-4 transition-colors duration-150 hover:decoration-current focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      {label} {digits > 0 && <span className="font-mono">{artifact.txHash.slice(0, digits)}</span>} <ArrowUpRight size={15} aria-hidden="true" />
    </a>
  )
}

/**
 * Our agent in the round window, on an ink block that stands on the rail, with what the registry
 * itself says about it above: the first thing on the page is a live read and not a picture of one.
 *
 * The ring takes what the stage leaves it, so the block is never higher than the stage. Its
 * picture is flat at the foot, a little above its own edge, so it is lowered by that much.
 */
function AgentWindow({ proof, failed }: { proof: ProofNetwork | null; failed: boolean }) {
  const verified = Boolean(proof?.live?.reachable && proof.live.matchesLedger)
  // The ledger's owner is shown only while ownerOf(0) agrees with it, so a token that has moved
  // is never shown under an address that no longer holds it.
  const owner = verified ? proof?.agent?.owner : undefined
  const unread = failed || (proof && !verified)
  const facts: { name: string; says: ReactNode }[] = [
    { name: 'Held by', says: owner ? <>A-Identity <span className="font-mono text-small">{short(owner)}</span></> : 'A-Identity' },
    { name: 'Listed in', says: 'The public list of agents' },
    { name: 'Network', says: 'Arc, real money' },
    { name: 'Checked', says: verified ? 'Read live' : unread ? 'No answer just now' : 'Reading the list' },
  ]
  return (
    <div className="arc-window tone tone-ink stage-rise w-full overflow-hidden rounded-t-panel px-6 pt-6 sm:px-8 sm:pt-7">
      <dl aria-label="Agent #0 in the public list of agents" className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-[auto_auto] sm:justify-between">
        {facts.map((f) => (
          <div key={f.name} className="min-w-0">
            <dt className="text-tiny text-foreground/75">{f.name}</dt>
            <dd className="text-small font-medium leading-snug sm:min-h-[1.45em]">{f.says}</dd>
          </div>
        ))}
      </dl>
      <Ring sizes="320px" className="arc-ring mx-auto mt-5">
        <span className="flex h-full flex-col items-center justify-center text-foreground">
          <span className="text-small font-medium text-foreground/85">Our agent</span>
          <span className="text-hero font-semibold">#0</span>
          <span className="text-small text-foreground/85">on Arc</span>
        </span>
      </Ring>
    </div>
  )
}

/** The list has answered or failed: a receipt that is not there now is not on its way. */
const settled = (proof: ProofNetwork | null, failed: boolean) => failed || proof !== null

function WhatRuns({ proof, paidChecks, failed }: { proof: ProofNetwork | null; paidChecks: PaidChecks | null; failed: { proof: boolean; checks: boolean } }) {
  // One sentence on who paid, so our own test payments are never read as demand. It names the
  // row for a screen reader; the three blocks say the same with one number each.
  const said = paidChecks?.split
    ? `checks paid with real money: ${paidChecks.split.internal} from our own wallets, ${paidChecks.split.external} from other wallets`
    : 'checks paid with real money'
  const one = receipt(proof, 'settlement', /Gateway/)
  const listRead = settled(proof, failed.proof)
  // A log that does not say who paid leaves the split unknown, and unknown is not zero.
  const part = (n: number | undefined) => (paidChecks ? (n ?? <span className="text-title">Not known</span>) : failed.checks ? <span className="text-title">Not read</span> : null)
  const figures: Figure[] = [
    {
      value: paidChecks ? paidChecks.count : failed.checks ? <span className="text-title">No answer just now</span> : null,
      label: 'checks paid with real money',
      note: one?.explorerUrl ? 'Open one receipt' : listRead ? 'See the full list' : 'Reading a receipt',
      href: one?.explorerUrl ?? '/proof/arc',
      tone: 'accent',
    },
    { value: part(paidChecks?.split?.internal), label: 'from our own wallets', note: 'We bought these from ourselves' },
    { value: part(paidChecks?.split?.external), label: 'from other wallets', note: 'Counted apart from ours' },
  ]
  return (
    <>
      {failed.proof && (
        <Notice tone="careful" className="mb-[var(--gap)]" title="The live list could not be read right now.">
          Every receipt is still on <Link to="/proof/arc" className="font-medium underline underline-offset-4">the page with all receipts</Link>.
        </Notice>
      )}
      <Figures items={figures} label={paidChecks ? `${paidChecks.count} ${said}` : said} />
      <div className="mt-[var(--head)]">
        <Shelf cols={3} label="What is on Arc's public record" from="right" className="md:grid-cols-3">
          <Block tone="ink" height="tall" object="agent" title="A public ID" text="Our agent is #0, the first entry in this public list of agents. We added it the day Arc opened.">
            <Receipt artifact={receipt(proof, 'mint')} label="See the entry" failed={listRead} />
          </Block>
          <Block tone="ink" height="tall" object="record" title="A public score" text="We wrote 60 of 1000 for our own agent. That counts its registration, not how it behaved. Anyone can look it up.">
            <Receipt artifact={receipt(proof, 'attestation')} label="See the score" failed={listRead} />
          </Block>
          <Block tone="ink" height="tall" object="safe" title="A vault that held" text="A locked box for real USDC, at most $1 a day. It paid, and it refused too large a payment. Retired 11 November 2026.">
            <div className="flex flex-wrap gap-x-5">
              <Receipt artifact={receipt(proof, 'settlement', /vault/i)} label="A payment" failed={listRead} />
              <Receipt artifact={receipt(proof, 'settlement', /refused by the contract/i)} label="A refusal" failed={listRead} />
            </div>
          </Block>
        </Shelf>
      </div>
    </>
  )
}

/** What each question on the page is called when an agent asks it. */
const TOOLS = [
  ['Should I pay this agent?', 'risk_check'],
  ['Is it who it says it is?', 'verify_agent'],
  ['How has it behaved?', 'reputation_score'],
  ['Can these two trade?', 'counterparty_check'],
  ['Everything, in one answer', 'agent_passport'],
] as const

const DEV_HEAD = 'mt-8 text-body font-semibold text-foreground'

/** The long story of the vault for everybody, and the exact names, addresses and calls for a developer. */
function Longer({ proof, failed }: { proof: ProofNetwork | null; failed: boolean }) {
  return (
    <Folds>
      <Fold title="What happened to the vault" size="sm">
        <p>
          The vault held real USDC with a limit of $1 a day. The network kept that limit, not our server. The vault paid inside its limits. On the day Arc opened we asked for a payment over its limit, and it was refused before anything was sent. On 2026-11-01 we sent one of 0.50 USDC, and Arc refused it in public.
        </p>
        <p className="mt-3">
          On 2026-11-11 the founder emptied the vault and it is retired. Its owner is our former wallet, an address we stopped using that day, and a vault cannot be handed to a new owner.
        </p>
        <p className="mt-2 text-foreground">
          <Receipt artifact={receipt(proof, 'deploy')} label="See where it was set up" failed={settled(proof, failed)} />
        </p>
      </Fold>
      <div data-dev>
        <Fold title="For developers" size="sm">
          <h3 className="text-body font-semibold text-foreground">Ask for a paid check over HTTP</h3>
          <CodeBlock title="risk_check over x402" note="On Arc Mainnet, from a Circle Gateway balance" code={PAY_SNIPPET} className="mt-3" />
          <h3 className={DEV_HEAD}>The name of each check</h3>
          <dl className="mt-2">
            {TOOLS.map(([ask, tool]) => (
              <div key={tool} className="flex flex-wrap justify-between gap-x-6 border-b border-border py-2.5">
                <dt>{ask}</dt>
                <dd className="font-mono text-small text-foreground">{tool}</dd>
              </div>
            ))}
          </dl>
          <h3 className={DEV_HEAD}>How the paid checks settle</h3>
          <p className="mt-2">Circle Gateway nanopayments and our own EIP-3009 rail both settled here, so two payment rails are live, both in USDC. Neither asks the buyer for gas, and on Arc the gas is USDC too.</p>
          <h3 className={DEV_HEAD}>Which registry agent #0 is on</h3>
          <p className="mt-2">The shared ERC-8004 identity registry on Arc Mainnet ({NETWORK}), <span className="break-hash font-mono">{REGISTRY}</span>. Base and Arbitrum One use the same registry, and the reputation registry beside it is shared as well. Arc Mainnet has the ERC-8004 ValidationRegistry too, but we have not wired it.</p>
          <h3 className={DEV_HEAD}>How the vault refused</h3>
          <p className="mt-2">
            The daily cap was enforced by the contract on chain. On launch day a payment over the limit came back as AboveAutoApprove in simulation, with nothing broadcast. On 2026-11-01 a 0.50 payment was mined and the contract reverted it on chain with the same error (tx 0x134de0b2...). The contract has no owner transfer.
          </p>
          <p className="mt-1 text-foreground">
            <Receipt artifact={receipt(proof, 'deploy')} label="The deploy" digits={10} failed={settled(proof, failed)} />
          </p>
          <h3 className={DEV_HEAD}>Reading the explorer from a script</h3>
          <p className="mt-2">Arc's public explorer opens in a browser with no sign-in. Only its JSON API turns scripts away with a bot check.</p>
        </Fold>
      </div>
    </Folds>
  )
}

const PLAINLY = [
  'Two parts still run with test money only: holding a payment until the work is done, and writing an identity check in public. Arc has a place for those identity checks with real money too, and we have not connected it yet.',
  'The first payments on Arc were ours. We bought from ourselves, and we count those payments apart.',
  "Everything we claim on this page has a receipt on Arc's public record. It opens in a browser, with no sign-in.",
  'We build on Arc. That does not mean the network or its makers endorse us.',
]

export default function Arc() {
  usePageMeta({
    title: 'Arc: check who gets the money before an agent pays | A-Identity',
    description:
      'Before an agent pays on Arc, we check who gets the money. The checks are paid in USDC, with real money since 2026-09-16, and every receipt is public.',
    canonical: 'https://a-identity.xyz/arc',
  })

  const { proof, paidChecks, gatewayPrices, directFee, failed } = useArcData()

  return (
    <ThemeScope className="min-h-screen">
      <main>
        <PageStage
          tone="lilac"
          above={
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 font-medium">
              {/* The mark is dark, and the stage is dark in more sets than the night ones: it always stands on its white disc. */}
              <ChainLogo id="arc" size={28} />
              Arc
              <span className="font-normal text-foreground/75">with real money since 16 September 2026</span>
            </span>
          }
          title="Know who you pay on Arc."
          lede="Before an agent pays on Arc, we check who gets the money. You get an answer with the reason. Your rule decides what happens."
          prop={{ node: <AgentWindow proof={proof} failed={failed.proof} /> }}
        >
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <Button asChild size="lg">
              <a href="#try">Check an agent</a>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <Link to="/proof/arc">See every receipt</Link>
            </Button>
          </div>
        </PageStage>
        <StopsNav stops={STOPS} />

        <Band id="running" stand>
          <BandHead title="Used on Arc, with real money." lede="Not a plan. Each of these has a public receipt you can open." />
          <WhatRuns proof={proof} paidChecks={paidChecks} failed={failed} />
        </Band>

        <Band id="try" tone="lilac">
          <ArcTry examples={ARC_EXAMPLES} footnote="This one is free. On Arc an agent pays $0.005 in USDC for the full answer, or $0.001 for an identity check alone." />
        </Band>

        <Band id="pay" tone="white">
          <BandHead title="What one check costs." lede="An agent can pay for the same answer in two ways, both in USDC. One costs less, the other needs no preparation." />
          <PayRails gatewayPrices={gatewayPrices} directFee={directFee} failed={failed} />
        </Band>

        {/* The words on the left, the one line to paste on the right, standing on the rail. What a
            developer needs beyond it is in the fold at the end of the page. */}
        <Band id="add" tone="violet" stand>
          <ul className="shelf lg:grid-cols-12" aria-label="How to add it">
            <li className="min-w-0 pb-[var(--head)] lg:col-span-5">
              <DisplayHeading>Add it to your agent.</DisplayHeading>
              <Lede className="mt-4">
                One line lets Claude look up an agent for free, when you ask it to. Cursor and other agents use the same address. To ask before every payment,{' '}
                <Link to="/how-it-works#begin" className="font-medium underline underline-offset-4 hover:no-underline">
                  use our package
                </Link>
                .
              </Lede>
            </li>
            <li className="min-w-0 self-end lg:col-span-7">
              <CodeBlock stands title="Paste this line to add it to Claude" note="The free checks work right away" code={MCP_COMMAND} className="rise" />
            </li>
          </ul>
        </Band>

        <Band id="plainly">
          <Plainly title="What is not ready, and what is ours." items={PLAINLY.map((t) => ({ key: t, says: t }))} link={{ to: '/explorer', label: 'Look up an agent' }}>
            <Longer proof={proof} failed={failed.proof} />
          </Plainly>
        </Band>
      </main>
      <SiteFooter
        call={{
          title: 'Do not take our word for it.',
          text: 'Tell us how your agents pay. We show you where the check fits.',
          to: '/contact',
          label: 'Talk to us',
          second: { href: '/how-it-works', label: 'See how it works' },
        }}
      />
    </ThemeScope>
  )
}
