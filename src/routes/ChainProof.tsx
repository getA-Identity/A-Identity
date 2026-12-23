import '../styles/proof.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import ChainLogo from '../components/app/ChainLogo'
import ArcSeasonProgress from '../components/proof/ArcSeasonProgress'
import StellarSow2Evidence, { type PublishedAccount, type Sow2Report } from '../components/proof/StellarSow2Evidence'
import StellarVaultsLive from '../components/proof/StellarVaultsLive'
import { Chip, Fact, InkBlock, Limit, OutLink, Stop, TrioBlock, linkClass, tapRow } from '../components/proof/parts'
import { plural } from '../components/proof/words'
import SiteFooter from '../components/sections/SiteFooter'
import { EmptyState } from '../components/site/EmptyState'
import { Fold, Folds } from '../components/site/Fold'
import { Notice } from '../components/site/Notice'
import PageStage from '../components/site/PageStage'
import SiteHeader from '../components/site/SiteHeader'
import StopsNav, { type PageStop } from '../components/site/StopsNav'
import ThemeScope from '../components/ThemeScope'
import { Button } from '../components/ui/button'
import { DisplayHeading } from '../components/ui/display'
import { SectionShell } from '../components/ui/section'
import { track } from '../lib/analytics'
import { apiFetch } from '../lib/api'
import { ARC_LEDGER_RETIRED } from '../lib/arc-ledger'
import { ago } from '../lib/format'
import { CHAINS, type ChainId } from '../lib/chains'
import { usePageMeta } from '../lib/head'
import { ownRailSplit, sumPaidChecks, type ByNetwork } from '../lib/paidChecks'

/**
 * /proof/:rail: what we actually did on a chain, with the transaction that proves it.
 *
 * The page opens with three numbers standing on the rail (payments settled, the dollars behind
 * them, the latest one with its link). Straight after them comes what the page does not prove,
 * on ink and at full width, because a reader should meet the limits before the evidence. Then
 * the evidence: what is particular to the network, the latest payments, the full ledger folded
 * per network, and how to check it yourself. The numbers and the ledger come from the backend,
 * so the saved page holds neither and says they load live, with no claim about the backend
 * being down.
 *
 * Settlements come from the rail that actually carries them. Algorand, Stellar and Celo keep
 * their own logs; the EIP-3009 chains share the facilitator's, filtered to this rail's
 * networks, and Circle Gateway nanopayments are added wherever that log has rows on them
 * (Arc Mainnet). Reading the facilitator for Algorand used to report "no settlements here"
 * on a rail that had them, and reading its default network's asset used to label Arc's USDC
 * as Robinhood Chain's USDG.
 *
 * The live tag on the agent re-reads ownerOf and tokenURI from the chain on every load, so this
 * page can say "this no longer matches" out loud.
 *
 * A former agent (one A-Identity registered that is still held by an address A-Identity retired,
 * because someone else holds its key) is shown apart from our agent: labeled not ours, with who
 * holds it re-read live, and never with a green chip. Payments from a retired address are labeled
 * as such and never count as external.
 */

type Artifact = {
  kind: string
  label: string
  txHash: string
  onChain?: string
  /** Set instead of onChain when the transaction landed on a chain the registry does not
   *  model. Such an artifact carries no explorer link, on purpose. */
  externalChain?: string
  blockNumber?: number
  /** UTC day the ledger closed. Stellar artifacts carry one; others may not yet. */
  date?: string
  /** Which commitment this transaction is evidence for (SOW1, SOW2-D2, rehearsal, ...). */
  deliverable?: string
  note?: string
  explorerUrl: string | null
}

type ContractRow = { name: string; address: string; note?: string; explorerUrl: string | null }

type LiveCheck =
  | {
      reachable: true
      checkedAt: string
      blockNumber: string
      owner?: string
      tokenUri?: string
      matchesLedger?: boolean
      /** Who holds the former agent now, re-read. Absent on an older backend. */
      formerAgent?: { owner: string | null; tokenUri: string | null; heldByRetired: boolean | null; matchesLedger: boolean | null; reason?: string }
      contracts: { name: string; address: string; deployed: boolean; archived?: boolean }[]
    }
  | { reachable: false; checkedAt: string; reason: string }

/** A retired, compromised address as the backend publishes it: not ours, someone else holds its key. */
type RetiredPayer = { address: string; label: string; retiredOn: string }

type Network = {
  chain: string
  name: string
  caip2: string
  status: string
  summary: string
  explorer: string | null
  agent?: { tokenId: string; caip: string; owner: string; tokenUri: string }
  /** An agent A-Identity registered that is still held by a retired address whose key someone else holds. Never ours. */
  formerAgent?: { tokenId: string; caip: string; heldBy: string; tokenUri: string; note: string }
  contractsLinked: ContractRow[]
  artifactsLinked: Artifact[]
  /** Absent on a backend older than the SoW 2 section. */
  accountsLinked?: PublishedAccount[]
  caveats: string[]
  live: LiveCheck
}

type RailProof = {
  slug: string
  title: string
  lede: string
  networks: Network[]
  howToVerify: string[]
  /** Only on the Stellar rail, and only from a backend that serves it. */
  sow2?: Sow2Report
}

type FacilitatorSettlement = {
  outcome: string
  tool: string
  network?: string
  assetSymbol: string
  value: string
  assetDecimals: number
  payer: string
  tx?: string
  authNonce?: string
  explorerUrl?: string
  ts?: string
}

type FacilitatorProof = {
  configured: boolean
  network: string
  /** The asset of the facilitator's DEFAULT network, not of the rail in the URL. A rail
   *  page reads its symbol from byNetwork instead. */
  assetSymbol: string | null
  totalSettlements: number
  totalUsd: number
  internalSettlements: number
  externalSettlements: number
  reverted: number
  ambiguous: number
  internalPayers: string[]
  /** Not ours, and what they paid counts as internal. Absent on an older backend. */
  retiredPayers?: RetiredPayer[]
  /** Per-chain breakdown. This page is per-rail, so it MUST read this rather than
   *  present the facilitator-wide totals as if they belonged to the rail in the URL. */
  byNetwork?: ByNetwork
  recent: FacilitatorSettlement[]
}

/** One Circle Gateway nanopayment, as GET /api/x402/gateway/proof publishes it. */
type GatewaySettlement = {
  /** credited: Gateway holds it for us, batch not on-chain yet. completed: the batch landed. */
  outcome: string
  tool: string
  network: string
  assetSymbol: string
  value: string
  assetDecimals: number
  payer: string
  tx?: string
  authNonce?: string
  transferId?: string
  explorerUrl?: string
  ts?: string
}

type GatewayProof = {
  configured: boolean
  internalSettlements: number
  externalSettlements: number
  failed: number
  unconfirmed: number
  internalPayers: string[]
  /** Not ours, and what they paid counts as internal. Absent on an older backend. */
  retiredPayers?: RetiredPayer[]
  /** Counts credited and completed rows, the same way the backend's own totals do. */
  byNetwork?: ByNetwork
  recent: GatewaySettlement[]
}

/** The shape the Algorand, Stellar and Celo rails publish at their own /proof. */
type OwnRailSettlement = {
  ts: string
  /** Absent on the Celo log, which records a row only once its facilitator says settled. */
  outcome?: string
  tool: string
  amountUsd: number
  assetSymbol?: string
  tx?: string
  explorerUrl?: string
  /** True when we paid ourselves. Absent on an older backend, which reads as not internal. */
  internal?: boolean
}
type OwnRailProof = {
  configured: boolean
  /** Absent on the Celo log, which settles in USDC only. */
  assetSymbol?: string | null
  totalSettlements: number
  totalUsd: number
  ambiguous?: number
  /** Only rails that tell our own wallets apart publish this. */
  externalSettlements?: number
  /** Published by a log that keeps only its latest rows. Once `capped`, every total above
   *  covers that window and not all time. */
  window?: { keepsLatest: number; rows: number; capped: boolean; since: string | null }
  recent: OwnRailSettlement[]
}

/** One settled payment, in the form the page renders whichever log it came from. */
type Sale = {
  key: string
  tool: string
  amountLabel: string
  tx?: string
  explorerUrl?: string
  ts?: string
  internal: boolean
  /** Paid by an address A-Identity retired as compromised: internal, never external, and not ours. */
  retired?: boolean
  /** The rail, named only when it is not the chain's default one. */
  via?: string
  /** Credited by Circle Gateway, with its on-chain batch still to land. */
  pending?: boolean
}

type Sales = {
  source: string
  /** What a row had to pass to be counted, in the words of the logs that were read. */
  basis: string
  configured: boolean
  assetSymbol: string | null
  count: number | null
  usd: number | null
  sales: Sale[]
  /** Counters the logs publish rail-wide, labeled with their scope. */
  counters: { label: string; value: string }[]
  /** True only when every log read says no payment came from outside our own wallets. */
  allInternal: boolean
  /** The count by who paid, for the headline. Null when a log does not publish it. The dollars are null on a rail that does not split them. */
  split: { internal: number; external: number; internalUsd: number | null; externalUsd: number | null } | null
  /** Set when the log has hit its row cap, so the count is a window rather than all time. */
  window?: { keepsLatest: number; since: string | null }
}

/**
 * Rails whose settlements live in their own log rather than the shared facilitator's.
 *
 * Celo is here because its payments never touch our facilitator: Celo's own facilitator
 * settles them and /api/celo/proof logs them. Without this entry /proof/celo read the
 * EIP-3009 log, filtered it to Celo, and printed "0 payments settled" over a rail with
 * hundreds of real ones.
 */
const OWN_RAIL_PROOF: Record<string, string> = {
  algorand: '/api/x402/algorand/proof',
  stellar: '/api/x402/stellar/proof',
  celo: '/api/celo/proof',
}

/**
 * What a row in a rail's own log had to pass, where that is not our own read of the chain.
 * Celo's log records a payment on its facilitator's word, so saying "we read it back" there
 * would claim a check this backend never makes.
 */
const OWN_RAIL_BASIS: Record<string, string> = {
  celo: "A payment counts once the facilitator Celo operates answers settled, and the row keeps the transaction hash it returned. We do not read that transfer back ourselves, so each hash links to the explorer for you to check.",
}

/** Gateway rows the backend counts as paid: the money is Circle-held or already batched. */
const GATEWAY_PAID = new Set(['credited', 'completed'])

const REFRESH_MS = 60_000

async function getJson<T>(path: string): Promise<T> {
  const res = await apiFetch(path)
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
  return (await res.json()) as T
}

/**
 * What each page can say before anything has loaded: the network's name, its mark, and what runs
 * there in one plain sentence.
 */
const HERE: Record<string, { name: string; chain: ChainId; runs: string }> = {
  arc: { name: 'Arc', chain: 'arc-mainnet', runs: 'Paid checks settle here in USDC, and a company can hold its own spend vault.' },
  stellar: { name: 'Stellar', chain: 'stellar', runs: 'Paid checks settle here in USDC, and a spend vault refuses a payment over its limit.' },
  algorand: { name: 'Algorand', chain: 'algorand', runs: 'Paid checks settle here in USDC, and none counts before we have read the transfer ourselves.' },
  base: { name: 'Base', chain: 'base', runs: 'Paid checks settled here in USDC through a payment service of our own, paused here since 2026-11-11. Circle Gateway can still take one; no payment through it is on this page yet.' },
  robinhood: { name: 'Robinhood Chain', chain: 'rhchain', runs: 'Paid checks settle here in USDG, through a payment service we run ourselves.' },
  arbitrum: { name: 'Arbitrum One', chain: 'arbitrum', runs: 'Paid checks settled here in USDC through a payment service of our own, which has been paused here since 2026-11-11.' },
  celo: { name: 'Celo', chain: 'celo', runs: 'Paid checks settle here in USDC, through the payment service Celo runs.' },
}

/** A testnet's chip says so: a green 'live' on it reads as real money. */
const isTestnet = (net: Network) => CHAINS.find((c) => c.caip2 === net.caip2)?.testnet ?? false

function NetworkChip({ net }: { net: Network }) {
  return isTestnet(net) ? <Chip tone="warn">testnet</Chip> : <Chip tone={net.status === 'live' ? 'ok' : 'warn'}>{net.status}</Chip>
}

function ExplorerLink({ href, children, className }: { href: string | null | undefined; children: React.ReactNode; className?: string }) {
  return href ? <OutLink href={href} className={className}>{children}</OutLink> : <span className="break-all font-mono text-[0.92em]">{children}</span>
}

/**
 * Whether an agent still matches the ledger, decided on the page from the values the backend read: the same holder,
 * in any case, and the same tokenURI. A backend older than 2026-11-25 set matchesLedger from ownerOf alone, and the
 * site and the backend deploy apart, so the page checks both values itself before it shows a green chip.
 */
function agentMatch(agent: { owner: string; tokenUri: string }, live: Extract<LiveCheck, { reachable: true }>): boolean | undefined {
  if (live.matchesLedger === undefined) return undefined
  return live.matchesLedger && live.owner?.toLowerCase() === agent.owner.toLowerCase() && live.tokenUri === agent.tokenUri
}

function AgentMatchChip({ agent, live }: { agent: { owner: string; tokenUri: string }; live: Extract<LiveCheck, { reachable: true }> }) {
  const match = agentMatch(agent, live)
  if (match === undefined) return null
  return match ? (
    <Chip tone="ok">re-read live: ownerOf and tokenURI match</Chip>
  ) : (
    <Chip tone="danger">re-read live: ownerOf or tokenURI no longer matches</Chip>
  )
}

const OWN_CHAIN_BASIS = 'A payment only counts once we have read the transfer back from the chain ourselves.'

const tsOf = (s: Sale) => (s.ts ? Date.parse(s.ts) || 0 : 0)

/** Newest first. The logs do not agree on an order (some append, some reverse), so the
 *  page sorts by timestamp rather than trusting either, and "latest" means latest. */
const newestFirst = (sales: Sale[]) => [...sales].sort((a, b) => tsOf(b) - tsOf(a))

const units = (value: string, decimals: number) => Number(value) / 10 ** decimals

/**
 * `explorer` is the rail's own chain explorer from the ledger, used only for a row that names
 * a transaction but no link (the Celo log), so the link derives from the registry rather than
 * being typed here.
 */
function fromOwnRail(p: OwnRailProof, source: string, basis: string, explorer: string | null): Sales {
  const sales = p.recent
    // A log without an outcome field records settled payments only; one with it also keeps
    // reverted and ambiguous rows, which are not payments.
    .filter((s) => (s.outcome ?? 'settled') === 'settled')
    .map((s) => ({
      key: s.tx ?? s.ts,
      tool: s.tool,
      amountLabel: `${s.amountUsd} ${s.assetSymbol ?? p.assetSymbol ?? 'USDC'}`,
      tx: s.tx,
      explorerUrl: s.explorerUrl ?? (s.tx && explorer ? `${explorer}/tx/${s.tx}` : undefined),
      ts: s.ts,
      internal: s.internal ?? false,
    }))
  return {
    source,
    basis,
    configured: p.configured,
    assetSymbol: p.assetSymbol ?? null,
    count: p.totalSettlements,
    usd: p.totalUsd,
    sales: newestFirst(sales),
    counters: [],
    allInternal: p.externalSettlements === 0,
    split: ownRailSplit(p.totalSettlements, p.externalSettlements),
    ...(p.window?.capped ? { window: { keepsLatest: p.window.keepsLatest, since: p.window.since } } : {}),
  }
}

/**
 * The EVM rails: our EIP-3009 facilitator on every one of them, plus Circle Gateway
 * nanopayments wherever the Gateway log has rows on this rail's networks (Arc Mainnet
 * today). Counts, dollars and the asset symbol all come from each log's byNetwork, summed
 * by the same helper /arc uses, so the two pages report the same payments.
 */
function fromEvmRails(fac: FacilitatorProof, gw: GatewayProof | null, railNets: Set<string>): Sales {
  const totals = sumPaidChecks([fac, gw], railNets)
  const direct = fac.recent.filter((s) => s.outcome === 'settled' && s.network != null && railNets.has(s.network))
  const viaGateway = (gw?.recent ?? []).filter((s) => GATEWAY_PAID.has(s.outcome) && railNets.has(s.network))
  const gatewayHere =
    gw != null && (viaGateway.length > 0 || Object.keys(gw.byNetwork ?? {}).some((caip) => railNets.has(caip)))
  const facMine = new Set(fac.internalPayers.map((a) => a.toLowerCase()))
  const gwMine = new Set((gw?.internalPayers ?? []).map((a) => a.toLowerCase()))
  // The addresses A-Identity retired: not ours, and what they paid counts as internal, never external. The
  // backend publishes them apart from its own wallets, and the build knows them too, so an older backend
  // cannot turn their rows external.
  const retired = new Set(
    [...ARC_LEDGER_RETIRED, ...(fac.retiredPayers ?? []), ...(gw?.retiredPayers ?? [])].map((r) => r.address.toLowerCase()),
  )
  const isRetiredPayer = (mine: Set<string>, payer: string) => !mine.has(payer.toLowerCase()) && retired.has(payer.toLowerCase())

  const sales: Sale[] = [
    ...direct.map((s) => ({
      key: `3009-${s.tx ?? s.authNonce ?? s.ts ?? s.value}`,
      tool: s.tool,
      amountLabel: `${units(s.value, s.assetDecimals)} ${s.assetSymbol}`,
      tx: s.tx,
      explorerUrl: s.explorerUrl,
      ts: s.ts,
      internal: facMine.has(s.payer.toLowerCase()) || retired.has(s.payer.toLowerCase()),
      retired: isRetiredPayer(facMine, s.payer),
    })),
    // Several Gateway payments can share one batch hash, so the key is the authorization.
    ...(gatewayHere ? viaGateway : []).map((s) => ({
      key: `gateway-${s.authNonce ?? s.transferId ?? s.ts ?? s.value}`,
      tool: s.tool,
      amountLabel: `${units(s.value, s.assetDecimals)} ${s.assetSymbol}`,
      tx: s.outcome === 'completed' ? s.tx : undefined,
      explorerUrl: s.outcome === 'completed' ? s.explorerUrl : undefined,
      ts: s.ts,
      internal: gwMine.has(s.payer.toLowerCase()) || retired.has(s.payer.toLowerCase()),
      retired: isRetiredPayer(gwMine, s.payer),
      via: 'Circle Gateway',
      pending: s.outcome !== 'completed',
    })),
  ]

  const counters = [
    { label: 'EIP-3009 internal / external (all chains)', value: `${fac.internalSettlements} / ${fac.externalSettlements}` },
    { label: 'EIP-3009 reverted / ambiguous (all chains)', value: `${fac.reverted} / ${fac.ambiguous}` },
  ]
  if (gw && gatewayHere) {
    counters.push(
      { label: 'Circle Gateway internal / external (all networks)', value: `${gw.internalSettlements} / ${gw.externalSettlements}` },
      { label: 'Circle Gateway failed / unconfirmed (all networks)', value: `${gw.failed} / ${gw.unconfirmed}` },
    )
  }

  return {
    source: gatewayHere
      ? 'GET /api/facilitator/proof and GET /api/x402/gateway/proof, filtered to this rail'
      : 'GET /api/facilitator/proof, filtered to this rail',
    basis: gatewayHere
      ? "An EIP-3009 payment only counts once we have read the transfer back from the chain ourselves. A Circle Gateway payment counts once Circle's transfers API confirms it, and links its batch transaction once that lands on-chain."
      : OWN_CHAIN_BASIS,
    configured: fac.configured || Boolean(gatewayHere && gw?.configured),
    assetSymbol: totals && totals.assetSymbols.length > 0 ? totals.assetSymbols.join(' and ') : null,
    count: totals?.count ?? null,
    usd: totals?.usd ?? null,
    sales: newestFirst(sales),
    counters,
    allInternal: fac.externalSettlements === 0 && (!gatewayHere || gw?.externalSettlements === 0),
    split: totals?.split ?? null,
  }
}

export default function ChainProof() {
  const { rail = 'robinhood' } = useParams()
  const [proof, setProof] = useState<RailProof | null>(null)
  const [facilitator, setFacilitator] = useState<FacilitatorProof | null>(null)
  const [gateway, setGateway] = useState<GatewayProof | null>(null)
  const [gatewayUnread, setGatewayUnread] = useState(false)
  // Kept with the path it was read from, so a rail's own log never shows on another rail.
  /** The settlement log was asked and did not answer: said in words, never shown as a zero. */
  const [logDown, setLogDown] = useState(false)
  const [ownRail, setOwnRail] = useState<{ path: string; data: OwnRailProof } | null>(null)
  const [failure, setFailure] = useState<null | 'unreachable' | 'missing'>(null)
  const [, setTick] = useState(0)
  const loadSeq = useRef(0)
  const ownRailPath = OWN_RAIL_PROOF[rail]

  usePageMeta({
    title: proof ? `${proof.title}: every claim, with its transaction | A-Identity` : 'On-chain proof | A-Identity',
    description:
      'The provenance ledger for one rail: the agent we minted, the contracts we verified and the transactions behind them. Agent ownership and contract code are re-read live from the chain on each load; payments come from the settlement logs.',
    canonical: `https://a-identity.xyz/proof/${rail}`,
  })

  const load = useCallback(() => {
    const seq = loadSeq.current + 1
    loadSeq.current = seq
    getJson<RailProof>(`/api/proof/${rail}`)
      .then((data) => {
        if (seq !== loadSeq.current) return
        setProof(data)
        setFailure(null)
      })
      .catch((e: unknown) => {
        if (seq !== loadSeq.current) return
        const code = (e as { status?: number }).status
        setFailure(code === 404 || code === 501 ? 'missing' : 'unreachable')
      })
    if (ownRailPath) {
      getJson<OwnRailProof>(ownRailPath)
        .then((data) => {
          if (seq !== loadSeq.current) return
          setOwnRail({ path: ownRailPath, data })
          setLogDown(false)
        })
        .catch(() => {
          if (seq === loadSeq.current) setLogDown(true)
        })
      return
    }
    // Both EVM logs are read together, so the headline never flashes one rail's count
    // before the other's arrives. A failed read keeps whatever the last good one said.
    void Promise.allSettled([
      getJson<FacilitatorProof>('/api/facilitator/proof'),
      getJson<GatewayProof>('/api/x402/gateway/proof'),
    ]).then(([fac, gw]) => {
      if (seq !== loadSeq.current) return
      if (fac.status === 'fulfilled') setFacilitator(fac.value)
      setLogDown(fac.status === 'rejected')
      if (gw.status === 'fulfilled') setGateway(gw.value)
      setGatewayUnread(gw.status === 'rejected')
    })
  }, [rail, ownRailPath])

  useEffect(() => {
    load()
    const id = window.setInterval(load, REFRESH_MS)
    return () => {
      loadSeq.current += 1
      window.clearInterval(id)
    }
  }, [load])

  // One proof_opened per visit to this page, with the rail as its only label: a slug from a
  // closed list, never an address. The ref keeps a re-render or a rail change from
  // counting the same visit twice.
  const tracked = useRef(false)
  useEffect(() => {
    if (tracked.current) return
    tracked.current = true
    track('proof_opened', { rail })
  }, [rail])

  useEffect(() => {
    // Re-render so the "checked Ns ago" caption keeps counting without new data.
    const id = window.setInterval(() => setTick((t) => t + 1), 5000)
    return () => window.clearInterval(id)
  }, [])

  const railNets = new Set(proof?.networks.map((n) => n.caip2) ?? [])
  const sales: Sales | null = ownRailPath
    ? ownRail && ownRail.path === ownRailPath
      ? fromOwnRail(
          ownRail.data,
          `GET ${ownRailPath}`,
          OWN_RAIL_BASIS[rail] ?? OWN_CHAIN_BASIS,
          proof?.networks.find((n) => n.explorer)?.explorer ?? null,
        )
      : null
    : facilitator && proof
      ? fromEvmRails(facilitator, gateway, railNets)
      : null
  const latest = sales?.sales[0]
  const noAnswer = !sales && (logDown || failure === 'unreachable') ? 'No answer' : null
  const here = HERE[rail]
  const name = here?.name ?? proof?.title ?? rail
  const hasLimits = Boolean(proof?.networks.some((n) => n.caveats.length > 0))
  const hasLedger = Boolean(proof)
  // The row of stops is made again when the ledger lands, so it only ever names what is on the page.
  const stops = useMemo<PageStop[]>(
    () => [
      ...(hasLimits ? [{ id: 'limits', label: 'Limits' }] : []),
      ...(rail === 'arc' ? [{ id: 'season', label: 'Arc season' }] : []),
      ...(rail === 'stellar' ? [{ id: 'delivered', label: 'What was delivered' }, { id: 'vaults', label: 'Vaults' }] : []),
      { id: 'payments', label: 'Payments' },
      ...(hasLedger ? [{ id: 'ledger', label: 'Ledger' }, { id: 'check', label: 'Check it yourself' }] : []),
    ],
    [rail, hasLimits, hasLedger],
  )
  const liveNet = proof?.networks.find((n) => n.status === 'live' && !isTestnet(n)) ?? proof?.networks[0]
  const notLoaded = `The numbers on this page load live from GET /api/proof/${rail} and the settlement logs, and they have not loaded yet. Give it a few seconds, or use the button to try again.`

  const retry = (
    <Button variant="secondary" onClick={load}>
      Try again
    </Button>
  )

  if (failure === 'missing' && !proof) {
    return (
      <ThemeScope className="min-h-screen">
        <SiteHeader />
        <main>
          <SectionShell size="lg">
            <h1 className="sr-only">No proof page here</h1>
            <EmptyState
              title="There is no proof page here yet."
              action={
                <Button asChild>
                  <Link to="/proof">See every network</Link>
                </Button>
              }
            >
              {`No published proof for "${rail}" yet. This page reads the backend's own rail index, so it starts working the moment one is published.`}
            </EmptyState>
          </SectionShell>
        </main>
        <SiteFooter owl={false} />
      </ThemeScope>
    )
  }

  return (
    <ThemeScope className="min-h-screen">
      <SiteHeader />
      <main>
        <PageStage
          title={`What we did on ${name}.`}
          lede={`${here?.runs ?? `Real payments on ${name}.`} Open a transaction link on this page to see it on-chain.`}
          above={
            <Link to="/proof" className="-ml-2 inline-flex min-h-11 items-center gap-2 rounded-full px-2 text-[15px] text-foreground/75 transition-colors duration-150 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
              <ArrowLeft size={17} aria-hidden="true" />
              Every network
            </Link>
          }
          coin={false}
          prop={{
            node: (
              <div className="trio">
                <TrioBlock tone="ink" value={sales ? (sales.count?.toLocaleString('en-US') ?? 'No answer') : noAnswer} foot={here && <ChainLogo id={here.chain} size={44} />}>
                  {sales?.count === 1 ? 'payment' : 'payments'} settled
                  {sales?.window ? ` in the log's latest ${sales.window.keepsLatest.toLocaleString('en-US')} rows` : ''}
                  {sales?.allInternal && sales.count ? ', all from our own wallets' : ''}
                  {sales && !sales.allInternal && sales.count && sales.split ? `: ${sales.split.internal} from our own wallets, ${sales.split.external} from other wallets` : ''}
                </TrioBlock>
                <TrioBlock tone="card" value={sales ? (sales.usd != null ? `$${sales.usd.toLocaleString('en-US', { maximumFractionDigits: 6 })}` : 'No answer') : noAnswer}>
                  paid {sales?.assetSymbol ? `in ${sales.assetSymbol}` : 'on-chain'}
                  {sales && !sales.allInternal && sales.split?.internalUsd != null ? `: $${sales.split.internalUsd} from our own wallets, $${sales.split.externalUsd} from other wallets` : ''}
                </TrioBlock>
                <TrioBlock tone="card" value={latest?.ts ? ago(latest.ts) : sales ? '-' : noAnswer} foot={liveNet && <NetworkChip net={liveNet} />}>
                  {latest?.explorerUrl ? (
                    <OutLink href={latest.explorerUrl} mono={false}>
                      the latest payment
                    </OutLink>
                  ) : (
                    'the latest payment'
                  )}
                </TrioBlock>
              </div>
            ),
          }}
        />
        <StopsNav stops={stops} />

        <div>
          {(failure || sales?.window || (!ownRailPath && gatewayUnread && !gateway)) && (
            <div className="mx-auto grid max-w-[1224px] gap-3 px-5 pt-10 sm:px-8">
              {failure && !proof && <Notice action={retry}>{notLoaded}</Notice>}
              {sales?.window && (
                <Notice>
                  This log keeps only its latest {sales.window.keepsLatest.toLocaleString('en-US')} rows
                  {sales.window.since ? `, which reach back to ${sales.window.since.slice(0, 10)}` : ''}, so the count and the
                  dollars above cover that window rather than every payment since the rail opened.
                </Notice>
              )}
              {!ownRailPath && gatewayUnread && !gateway && (
                <Notice tone="careful">
                  The Circle Gateway log could not be read just now, so any Gateway payments on this chain are missing from
                  these numbers until it answers.
                </Notice>
              )}
            </div>
          )}

          {/* What the ledger does not prove, in the open for every network: 'Not audited' and the rest are the
              first thing a reader should not have to go looking for. The caveats come from GET /api/proof/:rail,
              and chains/provenance.test.ts fails the build on an empty list. */}
          {proof && proof.networks.some((n) => n.caveats.length > 0) && (
            <SectionShell id="limits" className="pt-12 sm:pt-16">
              <InkBlock>
                <div className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)]">
                  <div>
                    <DisplayHeading>What this does not prove.</DisplayHeading>
                    <p className="mt-4 max-w-[36ch] text-[17px] leading-relaxed text-foreground/80">
                      Read this before the good news. Each line is one limit, and opens to the whole of it.
                    </p>
                  </div>
                  <div className="space-y-9">
                    {proof.networks.filter((n) => n.caveats.length > 0).map((net) => {
                      const limits = (
                        <div className="border-t border-foreground/15">
                          {net.caveats.map((c) => (
                            <Limit key={c} text={c} />
                          ))}
                        </div>
                      )
                      // Where real money moved, the limits stand open. The testnet's own wait on one line.
                      return isTestnet(net) && proof.networks.some((n) => !isTestnet(n) && n.caveats.length > 0) ? (
                        <Fold key={net.chain} size="sm" className="border-t [&>div]:max-w-none [&>div]:pr-0" title={`And on ${net.name}`} aside={plural(net.caveats.length, 'limit', 'limits')}>
                          {limits}
                        </Fold>
                      ) : (
                        <div key={net.chain}>
                          {proof.networks.length > 1 && <h3 className="mb-2 text-[17px] font-semibold text-foreground/75">{net.name}</h3>}
                          {limits}
                        </div>
                      )
                    })}
                  </div>
                </div>
              </InkBlock>
            </SectionShell>
          )}

          {/* The measures Circle set for the season, each counted from the settlement logs on every
              load. It reads its own endpoint and renders before the backend answers, so the page
              says the numbers load live and where from. */}
          {rail === 'arc' && <ArcSeasonProgress />}

          {/* The dated SoW 2 section. Rendered even when the backend has not answered, so the page
              says where the evidence comes from instead of leaving a hole where it should be. */}
          {rail === 'stellar' && (
            <StellarSow2Evidence
              sow2={proof?.sow2}
              networks={proof?.networks ?? []}
              state={proof ? 'ready' : failure ? 'unreachable' : 'loading'}
              onRetry={load}
            />
          )}

          {/* The vaults that enforce the policy on this rail, re-read from the ledger. */}
          {rail === 'stellar' && (
            <Stop
              id="vaults"
              title="The vaults, right now."
              text={
                <>
                  <p>Read from the ledger on every load, not copied from a deployment record.</p>
                  <p className="mt-4">
                    The flagship vaults are ours, and so are their owner keys. A vault whose owner is a passkey rather than a
                    key we hold is what the testnet passkey page sets up:{' '}
                    <Link to="/stellar?network=testnet" className={linkClass}>
                      the passkey vault on testnet
                    </Link>
                    .
                  </p>
                </>
              }
            >
              <StellarVaultsLive />
            </Stop>
          )}

          {/* The latest payments, from the log that actually carries this rail. */}
          <Stop
            id="payments"
            title="The latest payments."
            text={rail === 'celo' && (
              <Link to="/celo-proof" className={linkClass}>
                Open the Celo payment log
              </Link>
            )}
          >
            {!sales ? (
              <p className="border-y border-foreground/15 py-6 text-[17px] text-foreground/75">{noAnswer ? 'The settlement log gave no answer just now. This page asks again every minute.' : 'The payments load live from the settlement log.'}</p>
            ) : !sales.configured ? (
              <p className="text-[17px] leading-relaxed text-foreground/80">
                No payment rail is configured for this chain on the backend right now. This section fills
                itself in the moment one is, and shows real zeros until then.
              </p>
            ) : (
              <>
                {sales.sales.length === 0 ? (
                  <p className="border-y border-foreground/15 py-6 text-[17px] text-foreground/75">No settled payment on this rail yet.</p>
                ) : (
                  <ul className="border-t border-foreground/15">
                    {sales.sales.slice(0, 8).map((s) => (
                      <li key={s.key} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 border-b border-foreground/15 py-4">
                        <span className="min-w-0">
                          <span className="text-[17px] font-semibold tabular-nums">{s.amountLabel}</span>
                          <span className="block text-[15px] text-foreground/75">
                            for {s.tool}
                            {s.via && ` via ${s.via}`}
                            {s.ts && `, ${ago(s.ts)}`}
                          </span>
                        </span>
                        <span className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[15px]">
                          {s.pending && <Chip tone="muted">batch pending</Chip>}
                          {s.internal && <Chip tone="warn">{s.retired ? 'internal: retired payer, not ours' : 'internal'}</Chip>}
                          {s.tx && <ExplorerLink href={s.explorerUrl} className={tapRow}>{s.tx.length > 20 ? `${s.tx.slice(0, 8)}...${s.tx.slice(-6)}` : s.tx}</ExplorerLink>}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <Fold size="sm" title="What counts as a payment here">
                  <p>
                    Read from {sales.source}. {sales.basis} Payments from our own wallets are labeled internal where the
                    log records them, and so are payments from an address A-Identity retired: not ours, and
                    never counted as external.
                  </p>
                  {sales.counters.length > 0 && (
                    <dl className="mt-3">
                      {sales.counters.map((c) => (
                        <Fact key={c.label} label={c.label}>
                          {c.value}
                        </Fact>
                      ))}
                    </dl>
                  )}
                </Fold>
              </>
            )}
          </Stop>

          {/* The full ledger, folded per network. It arrives from the backend, so it is not in the
              saved page; the page itself stays short, and a reader opens it to see every row. */}
          {proof && (
            <Stop id="ledger" title="The full ledger." text={<p>Everything we recorded: the agent, the contracts and every transaction. The agent and the contracts are read again from the chain on each load.</p>}>
              <Folds>
                <Fold size="sm" title="The story in short">
                  <p>{proof.lede}</p>
                </Fold>
                {proof.networks.map((net) => (
                  <Fold key={net.chain} title={<>Show the full ledger: {net.name}</>} aside={plural(net.artifactsLinked.length, 'transaction', 'transactions')}>
                    <div>
                      <div className="flex flex-wrap items-center gap-3">
                        <NetworkChip net={net} />
                        <span className="break-all font-mono text-[15px]">{net.caip2}</span>
                      </div>
                    </div>
                    <p className="mt-4">{net.summary}</p>

                    {/* The agent, and whether the chain still agrees with what we recorded. */}
                    {net.agent && (
                      <div className="mt-8">
                        <div className="flex flex-wrap items-center gap-3">
                          <h3 className="text-xl font-semibold tracking-[-0.018em] text-foreground">Agent #{net.agent.tokenId}</h3>
                          {net.live.reachable ? (
                            <AgentMatchChip agent={net.agent} live={net.live} />
                          ) : (
                            <Chip tone="warn">chain unreachable right now</Chip>
                          )}
                        </div>
                        <dl className="mt-2">
                          <Fact label="CAIP id">{net.agent.caip}</Fact>
                          <Fact label="Owner">
                            <ExplorerLink href={net.explorer ? `${net.explorer}/address/${net.agent.owner}` : null}>{net.agent.owner}</ExplorerLink>
                          </Fact>
                          <Fact label="Token URI">{net.agent.tokenUri}</Fact>
                          {net.live.reachable && net.live.tokenUri !== undefined && net.live.tokenUri !== net.agent.tokenUri && (
                            <Fact label="Token URI, re-read live">{net.live.tokenUri}</Fact>
                          )}
                          {net.live.reachable && (
                            <Fact label="Checked">
                              block {net.live.blockNumber}, {ago(net.live.checkedAt)}
                            </Fact>
                          )}
                          {!net.live.reachable && <Fact label="Live read failed">{net.live.reason}</Fact>}
                        </dl>
                      </div>
                    )}

                    {/* A former agent: registered by A-Identity, still held by a retired address, not ours. Who holds it
                        is re-read live, and nothing here is a green chip or an owner link: we do not vouch for it. */}
                    {net.formerAgent && (
                      <div className="mt-8 rounded-[24px] bg-warn/10 px-5 py-6 sm:px-7">
                        <div className="flex flex-wrap items-center gap-3">
                          <h3 className="text-xl font-semibold tracking-[-0.018em] text-foreground">Former agent #{net.formerAgent.tokenId}</h3>
                          <Chip tone="warn">not ours: held by a retired address</Chip>
                        </div>
                        <p className="mt-3 [overflow-wrap:anywhere]">{net.formerAgent.note}</p>
                        <dl className="mt-2">
                          <Fact label="CAIP id">{net.formerAgent.caip}</Fact>
                          <Fact label="Held by, as recorded">{net.formerAgent.heldBy}</Fact>
                          {net.live.reachable && net.live.formerAgent && (
                            <Fact label="Re-read live">
                              {net.live.formerAgent.owner === null
                                ? `could not be read: ${net.live.formerAgent.reason ?? 'no answer'}`
                                : net.live.formerAgent.heldByRetired
                                  ? `still held by the retired address, block ${net.live.blockNumber}, ${ago(net.live.checkedAt)}`
                                  : `now held by ${net.live.formerAgent.owner}, block ${net.live.blockNumber}, ${ago(net.live.checkedAt)}`}
                            </Fact>
                          )}
                          {!net.live.reachable && <Fact label="Live read failed">{net.live.reason}</Fact>}
                        </dl>
                      </div>
                    )}

                    {/* Contracts, each with whether code is actually there right now. */}
                    <Fold size="sm" className="mt-8 border-t" title="Contracts" aside={String(net.contractsLinked.length)}>
                      <ul>
                        {net.contractsLinked.map((c) => {
                          const live = net.live.reachable
                            ? net.live.contracts.find((x) => x.address.toLowerCase() === c.address.toLowerCase())
                            : undefined
                          return (
                            <li key={c.address} className="border-b border-foreground/15 py-4 text-[15px] last:border-0">
                              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                <span className="text-[17px] font-medium text-foreground">{c.name}</span>
                                {live && (
                                  <Chip tone={live.archived ? 'warn' : live.deployed ? 'ok' : 'danger'}>{live.archived ? 'archived' : live.deployed ? 'code present' : 'no code'}</Chip>
                                )}
                              </span>
                              <span className="mt-1 block">
                                <ExplorerLink href={c.explorerUrl}>{c.address}</ExplorerLink>
                              </span>
                              {c.note && <p className="mt-1.5 leading-relaxed [overflow-wrap:anywhere]">{c.note}</p>}
                            </li>
                          )
                        })}
                      </ul>
                    </Fold>

                    {/* The transactions. */}
                    <Fold size="sm" title="Transactions" aside={String(net.artifactsLinked.length)}>
                      <ul>
                        {net.artifactsLinked.map((a) => (
                          <li key={a.txHash} className="border-b border-foreground/15 py-4 text-[15px] last:border-0">
                            <span className="block text-[17px] font-medium leading-snug text-foreground [overflow-wrap:anywhere]">{a.label}</span>
                            <span className="mt-1 block">
                              <ExplorerLink href={a.explorerUrl}>{a.txHash}</ExplorerLink>
                            </span>
                            <p className="mt-1.5 leading-relaxed [overflow-wrap:anywhere]">
                              {a.kind}
                              {a.date ? ` - ${a.date}` : ''}
                              {a.deliverable ? ` - ${a.deliverable}` : ''}
                              {a.blockNumber ? ` - block ${a.blockNumber}` : ''}
                              {a.externalChain
                                ? ` - on ${a.externalChain}, which we do not wire, so there is no link to derive`
                                : a.onChain !== net.chain
                                  ? ` - on ${a.onChain}`
                                  : ''}
                              {a.note ? ` - ${a.note}` : ''}
                            </p>
                          </li>
                        ))}
                      </ul>
                    </Fold>
                  </Fold>
                ))}
              </Folds>
            </Stop>
          )}

          {proof && (
            <Stop id="check" title="How to check this yourself." text={<p>You do not have to take our word for any of it.</p>}>
              <ol className="border-t border-foreground/15">
                {proof.howToVerify.map((h) => (
                  <li key={h} className="border-b border-foreground/15 py-5 text-[17px] leading-relaxed text-foreground/85 [overflow-wrap:anywhere]">
                    {h}
                  </li>
                ))}
              </ol>
            </Stop>
          )}
        </div>
      </main>
      <SiteFooter call={{ title: 'Check an address before you pay it.', to: '/check', label: 'Check it', second: { href: '/proof', label: 'Every network' } }} />
    </ThemeScope>
  )
}
