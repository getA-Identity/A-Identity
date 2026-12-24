import '../styles/proof.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import ChainLogo from '../components/app/ChainLogo'
import ArcSeasonProgress, { type SeasonParts } from '../components/proof/ArcSeasonProgress'
import StellarSellerReceipts from '../components/proof/StellarSellerReceipts'
import StellarSow2Evidence, { type PublishedAccount, type Sow2Report } from '../components/proof/StellarSow2Evidence'
import StellarSow3Evidence from '../components/proof/StellarSow3Evidence'
import StellarVaultsLive from '../components/proof/StellarVaultsLive'
import PaymentTrack, { type Payment } from '../components/proof/PaymentTrack'
import { Chip, EveryNetwork, Fact, ForDevelopers, Limit, Net, OutLink, Stop, Waiting, linkClass, tapRow } from '../components/proof/parts'
import { HERE, bought, plural, since } from '../components/proof/words'
import SiteFooter from '../components/sections/SiteFooter'
import { Band, nth } from '../components/site/Band'
import { Figures } from '../components/site/Figures'
import { Fold, Folds } from '../components/site/Fold'
import { Notice } from '../components/site/Notice'
import PageStage from '../components/site/PageStage'
import StopsNav, { type PageStop } from '../components/site/StopsNav'
import ThemeScope from '../components/ThemeScope'
import { Button } from '../components/ui/button'
import { track } from '../lib/analytics'
import { ARC_LEDGER_RETIRED } from '../lib/arc-ledger'
import { ago } from '../lib/format'
import { CHAINS } from '../lib/chains'
import { usePageMeta } from '../lib/head'
import { SOW3_BLOCK } from '../lib/stellar-readiness-words'
import { RECEIPT_WORDS } from '../lib/stellar/receipts'
import { isList, isNum, isObj, isStr, maybe, readShape, useSteadyRead } from '../lib/shape'
import { cn } from '../lib/utils'
import { ownRailSplit, sumPaidChecks, type ByNetwork } from '../lib/paidChecks'

/**
 * /proof/:rail: what we actually did on a chain, with the transaction that proves it.
 *
 * The page opens with three numbers standing on the rail (payments settled, the dollars behind
 * them, the latest one with its link). Straight after them comes what the page does not prove,
 * on a calm floor of its own, because a reader should meet the limits before the evidence. Then
 * the evidence: the latest payments as tokens on a rail, what is particular to the network and
 * how to check it yourself. Those floors are for a buyer and speak plainly; the full ledger, the
 * records word for word and how each log counts stand in the one part for developers. Every network has the same
 * floors in the same order, so two pages can be compared. The numbers and the ledger come from the backend,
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
  /** Only the Stellar log publishes it: 'facilitated' is a payment our facilitator moved to
   *  another seller's payTo, which is not a sale of ours and is not in the log's totals. */
  kind?: string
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
  /** The log says whose it was. Only then may a row that is not ours be called somebody else's. */
  told: boolean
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
  /** The same for a buyer. */
  plainBasis: string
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
const OWN_RAIL_BASIS: Record<string, { basis: string; plain: string }> = {
  celo: {
    basis: "A payment counts once the facilitator Celo operates answers settled, and the row keeps the transaction hash it returned. We do not read that transfer back ourselves, so each hash links to the explorer for you to check.",
    plain: 'A payment counts once the payment service that Celo runs says it is paid. We do not check that a second time on this page.',
  },
}

/** How anybody can check a payment without us. */
const CHECK_STEPS = [
  { what: 'Open a receipt.', how: "Every payment with a receipt links to the network's own public record. We do not run that site." },
  { what: 'Compare it with this page.', how: 'It shows the amount, the time, who paid and who got the money.', circle: ' A receipt from Circle can cover many payments at once.' },
  { what: 'See whose money it was.', how: 'A payment of our own says so in its row, wherever our list can tell. The limits above say what these payments do not show.' },
]

/** Gateway rows the backend counts as paid: the money is Circle-held or already batched. */
const GATEWAY_PAID = new Set(['credited', 'completed'])

const REFRESH_MS = 60_000

const isAgent = (a: unknown) => isObj(a) && isStr(a.owner) && isStr(a.tokenUri)
const isLive = (v: unknown) => isObj(v) && (v.reachable === false || (v.reachable === true && isList(v.contracts, (c) => isObj(c) && isStr(c.address))))
const isNetwork = (n: unknown) =>
  isObj(n) &&
  [n.chain, n.name, n.caip2].every(isStr) &&
  isList(n.caveats, isStr) &&
  isList(n.artifactsLinked) &&
  isList(n.contractsLinked, (c) => isObj(c) && isStr(c.address)) &&
  maybe(n.accountsLinked, isList) &&
  maybe(n.agent, isAgent) &&
  isLive(n.live)
const isSow2 = (s: unknown) => isObj(s) && isList(s.deliverables, (d) => isObj(d) && isList(d.links)) && isList(s.caveats, isStr)
const isRailProof = (v: unknown) => isObj(v) && isList(v.networks, isNetwork) && isList(v.howToVerify, isStr) && maybe(v.sow2, isSow2)

/** The two EVM logs: rows that name who paid, and the wallets that are ours. */
const isEvmLog = (v: unknown) =>
  isObj(v) &&
  isList(v.recent, (r) => isObj(r) && isStr(r.payer) && isStr(r.tool)) &&
  isList(v.internalPayers, isStr) &&
  maybe(v.retiredPayers, (l) => isList(l, (r) => isObj(r) && isStr(r.address))) &&
  maybe(v.byNetwork, (b) => isObj(b) && Object.values(b).every((n) => isObj(n) && isNum(n.count) && isNum(n.usd)))
const isOwnRailLog = (v: unknown) => isObj(v) && isNum(v.totalSettlements) && isNum(v.totalUsd) && isList(v.recent, (r) => isObj(r) && isStr(r.tool)) && maybe(v.window, isObj)

/** A testnet's chip says so: a green 'live' on it reads as real money. */
const isTestnet = (net: Network) => CHAINS.find((c) => c.caip2 === net.caip2)?.testnet ?? false

function NetworkChip({ net }: { net: Network }) {
  return isTestnet(net) ? <Chip tone="warn">test money</Chip> : <Chip tone={net.status === 'live' ? 'ok' : 'warn'}>{net.status === 'live' ? 'real money' : net.status}</Chip>
}

function ExplorerLink({ href, children, className }: { href: string | null | undefined; children: React.ReactNode; className?: string }) {
  return href ? <OutLink href={href} className={className}>{children}</OutLink> : <span className="break-all font-mono text-small">{children}</span>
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
const OWN_CHAIN_PLAIN = "A payment counts only after we have seen it ourselves in the network's public record."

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
function fromOwnRail(p: OwnRailProof, source: string, words: { basis: string; plain: string }, explorer: string | null): Sales {
  const sales = p.recent
    // A log without an outcome field records settled payments only; one with it also keeps
    // reverted and ambiguous rows, which are not payments.
    .filter((s) => (s.outcome ?? 'settled') === 'settled')
    // The count and the dollars above are our own sales. A facilitated payment is in neither,
    // so it is not listed among them either: the seller receipts floor lists it, labeled.
    .filter((s) => s.kind !== 'facilitated')
    .map((s) => ({
      key: s.tx ?? s.ts,
      tool: s.tool,
      amountLabel: `${s.amountUsd} ${s.assetSymbol ?? p.assetSymbol ?? 'USDC'}`,
      tx: s.tx,
      explorerUrl: s.explorerUrl ?? (s.tx && explorer ? `${explorer}/tx/${s.tx}` : undefined),
      ts: s.ts,
      internal: s.internal ?? false,
      told: s.internal !== undefined,
    }))
  return {
    source,
    basis: words.basis,
    plainBasis: words.plain,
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
      told: facMine.size > 0,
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
      told: gwMine.size > 0,
      retired: isRetiredPayer(gwMine, s.payer),
      via: 'Circle',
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
    plainBasis: gatewayHere
      ? "A payment to us directly counts only after we have seen it ourselves in the network's public record. A payment through Circle counts once Circle confirms it, and its receipt follows when Circle writes it to the public record."
      : OWN_CHAIN_PLAIN,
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
  const ownRailPath = OWN_RAIL_PROOF[rail]

  usePageMeta({
    title: HERE[rail] ? `Payments on ${HERE[rail].name}, with receipts | A-Identity` : 'Payments, with receipts | A-Identity',
    description: `Real payments on ${HERE[rail]?.name ?? 'one network'}: how many, whose money it was, when, and receipts anyone can open. What they do not prove stands near the top.`,
    canonical: `https://a-identity.xyz/proof/${rail}`,
  })

  const read = useCallback(
    (live: () => boolean) => {
      const ledger = readShape<RailProof>(`/api/proof/${rail}`, isRailProof)
        .then((data) => {
          if (!live()) return
          setProof(data)
          setFailure(null)
        })
        .catch((e: unknown) => {
          if (!live()) return
          const code = (e as { status?: number }).status
          setFailure(code === 404 || code === 501 ? 'missing' : 'unreachable')
        })
      if (ownRailPath) {
        const own = readShape<OwnRailProof>(ownRailPath, isOwnRailLog)
          .then((data) => {
            if (!live()) return
            setOwnRail({ path: ownRailPath, data })
            setLogDown(false)
          })
          .catch(() => {
            if (live()) setLogDown(true)
          })
        return Promise.all([ledger, own])
      }
      // Both EVM logs are read together, so the headline never flashes one rail's count
      // before the other's arrives. A failed read keeps whatever the last good one said.
      const logs = Promise.allSettled([
        readShape<FacilitatorProof>('/api/facilitator/proof', isEvmLog),
        readShape<GatewayProof>('/api/x402/gateway/proof', isEvmLog),
      ]).then(([fac, gw]) => {
        if (!live()) return
        if (fac.status === 'fulfilled') setFacilitator(fac.value)
        setLogDown(fac.status === 'rejected')
        if (gw.status === 'fulfilled') setGateway(gw.value)
        setGatewayUnread(gw.status === 'rejected')
      })
      return Promise.all([ledger, logs])
    },
    [rail, ownRailPath],
  )
  const load = useSteadyRead(read, REFRESH_MS)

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
          OWN_RAIL_BASIS[rail] ?? { basis: OWN_CHAIN_BASIS, plain: OWN_CHAIN_PLAIN },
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
      { id: 'payments', label: 'Payments' },
      ...(rail === 'arc' ? [{ id: 'season', label: 'Who paid' }] : []),
      ...(rail === 'stellar' ? [{ id: SOW3_BLOCK.id, label: SOW3_BLOCK.stop }, { id: 'vaults', label: 'Vaults' }] : []),
      ...(rail === 'stellar' && !failure ? [{ id: 'receipts', label: 'Seller receipts' }] : []),
      { id: 'check', label: 'Check it yourself' },
      ...(hasLedger ? [{ id: 'developers', label: 'For developers' }] : []),
    ],
    [rail, hasLimits, hasLedger, failure],
  )
  const liveNet = proof?.networks.find((n) => n.status === 'live' && !isTestnet(n)) ?? proof?.networks[0]
  const notLoaded = 'The numbers on this page are read live from our service, and it gave no full answer just now. This page asks again every minute, or press the button to ask now.'

  const retry = (
    <Button variant="secondary" onClick={load}>
      Try again
    </Button>
  )

  if (failure === 'missing' && !proof) {
    return (
      <ThemeScope className="min-h-screen">
        <main className="proof-page">
          <PageStage tone="ink" above={<EveryNetwork />} title="There is no proof page here yet." lede={`We have published nothing for "${rail}" yet. The page fills itself as soon as we do.`} prop={{ owl: 'resting' }}>
            <Button asChild size="lg">
              <Link to="/proof">See every network</Link>
            </Button>
          </PageStage>
        </main>
        <SiteFooter call={{ title: 'Know who gets the money before you pay.', to: '/contact', label: 'Talk to us', second: { href: '/how-it-works', label: 'See how it works' } }} />
      </ThemeScope>
    )
  }

  const windowLimit = sales?.window
    ? `The count and the dollars on this page cover only the latest ${sales.window.keepsLatest.toLocaleString('en-US')} payments. They are not every payment since we started here.${sales.window.since ? ` The list reaches back to ${sales.window.since.slice(0, 10)}.` : ''}`
    : null

  /** The newest payments as the page shows them, on the rail and as rows. */
  const shown: Payment[] = (sales?.configured ? sales.sales : []).slice(0, 8).map((s) => ({
    key: s.key,
    amount: s.amountLabel,
    what: `for ${bought(s.tool)}${s.via ? `, through ${s.via}` : ''}`,
    when: s.ts ? ago(s.ts) : null,
    chips: (s.pending || s.internal || s.told) && (
      <>
        {s.pending && <Chip tone="muted">receipt to follow</Chip>}
        {s.internal && <Chip tone="warn">{s.retired ? 'counted with ours: old address, not ours now' : 'our own'}</Chip>}
        {!s.internal && s.told && <Chip tone="muted">from someone else</Chip>}
      </>
    ),
    link: s.tx ? (
      s.explorerUrl ? (
        <OutLink href={s.explorerUrl} mono={false} className={tapRow} label={`Receipt: ${s.amountLabel} for ${bought(s.tool)}${s.ts ? `, ${ago(s.ts)}` : ''}`}>
          Receipt
        </OutLink>
      ) : (
        'No link to its receipt'
      )
    ) : (
      'No receipt yet'
    ),
    said: `${s.amountLabel} for ${bought(s.tool)}${s.ts ? `, ${ago(s.ts)}` : ''}${s.internal ? ', from our own side' : ''}. Show its receipt.`,
  }))

  const said = (n: number) => n.toLocaleString('en-US')
  /** Whose payments the count is made of, said before anything else about them. */
  const ours = !sales?.count
    ? null
    : sales.allInternal || sales.split?.external === 0
      ? sales.count === 1
        ? 'The one payment counted on this page came from our own wallet.'
        : `${sales.count === 2 ? 'Both' : `All ${said(sales.count)}`} payments counted on this page came from our own wallets.`
      : sales.split
        ? `${said(sales.split.internal)} of the ${said(sales.count)} payments counted on this page came from our own wallets.`
        : null

  /** The page, with what only the Arc page has: who paid there, and the measures of its season. */
  const page = (season: SeasonParts | null) => (
    <ThemeScope className="min-h-screen">
      <main className="proof-page">
        <PageStage
          tone="ink"
          title={/Chain/.test(name) ? <span data-names>{`Payments on ${name}.`}</span> : `Payments on ${name}.`}
          lede={here?.runs ?? `Real payments on ${name}.`}
          above={<EveryNetwork />}
          prop={{ object: 'record' }}
        >
          {here && (
            <p className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2 text-body">
              <ChainLogo id={here.chain} size={44} />
              <span className="font-semibold">
                <Net name={here.name} />
              </span>
              {liveNet && <NetworkChip net={liveNet} />}
            </p>
          )}
        </PageStage>
        <StopsNav stops={stops} />

        <Band stand label="The payments in numbers">
          {((failure && !proof) || (windowLimit && !hasLimits) || (!ownRailPath && gatewayUnread && !gateway)) && (
            <div className="mb-[var(--head)] grid gap-3">
              {failure && !proof && <Notice action={retry}>{notLoaded}</Notice>}
              {windowLimit && !hasLimits && <Notice>{windowLimit}</Notice>}
              {!ownRailPath && gatewayUnread && !gateway && (
                <Notice tone="careful">
                  The list of payments through Circle could not be read just now. If there are any on this network, they are missing from these numbers until it answers.
                </Notice>
              )}
            </div>
          )}
          <Figures
            label="The payments in numbers"
            items={[
              {
                tone: 'accent',
                value: sales ? (sales.count?.toLocaleString('en-US') ?? 'No answer') : noAnswer,
                label: <>
                  {sales?.count === 1 ? 'payment' : 'payments'}
                  {sales?.window ? `, the latest ${said(sales.window.keepsLatest)} on our list` : ''}
                  {sales?.allInternal && sales.count ? (sales.count === 1 ? ', from our own wallet' : ', all from our own wallets') : ''}
                </>,
                note: sales && !sales.allInternal && sales.count && sales.split ? `${sales.split.internal} from our own wallets, ${sales.split.external} from other wallets` : undefined,
              },
              {
                value: sales ? (sales.usd != null ? `$${sales.usd.toLocaleString('en-US', { maximumFractionDigits: 6 })}` : 'No answer') : noAnswer,
                label: `paid${sales?.assetSymbol ? ` in ${sales.assetSymbol}` : ''}`,
                note: sales && !sales.allInternal && sales.split?.internalUsd != null ? `$${sales.split.internalUsd} from our own wallets, $${sales.split.externalUsd} from other wallets` : undefined,
              },
              {
                ...(latest?.ts ? since(ago(latest.ts), 'the latest payment') : { value: sales ? '-' : noAnswer, label: 'the latest payment' }),
                href: latest?.explorerUrl,
                note: latest ? (latest.explorerUrl ? 'Open its receipt' : `${latest.amountLabel} for ${bought(latest.tool)}`) : undefined,
              },
            ]}
          />
        </Band>

        {/* What the record does not prove, in the open for every network: 'not audited' and the rest are the
            first thing a reader should not have to go looking for. The limits come from GET /api/proof/:rail,
            chains/provenance.test.ts fails the build on an empty list, and Limit says them in plain words. */}
        {proof && proof.networks.some((n) => n.caveats.length > 0) && (
          <Stop
            id="limits"
            tone="white"
            title="What this does not prove."
            text={
              <>
                {ours && <p className="font-medium text-foreground">{ours}</p>}
                <p>Read this first. Each line is one limit, and opens to the whole of it.</p>
              </>
            }
          >
            <div className="space-y-10">
              {proof.networks.filter((n) => n.caveats.length > 0).map((net, at) => {
                const limits = (
                  <div className="border-t border-border">
                    {at === 0 && windowLimit && <Limit text={windowLimit} />}
                    {net.caveats.map((c) => (
                      <Limit key={c} text={c} />
                    ))}
                  </div>
                )
                // Where real money moved, the limits stand open. The test network's own wait on one line.
                return isTestnet(net) && proof.networks.some((n) => !isTestnet(n) && n.caveats.length > 0) ? (
                  <Fold key={net.chain} className="border-t [&>div]:max-w-none [&>div]:pr-0" title={<>And on the <Net name={net.name} /></>} aside={plural(net.caveats.length, 'limit', 'limits')}>
                    {limits}
                  </Fold>
                ) : (
                  <div key={net.chain}>
                    {proof.networks.length > 1 && (
                      <h3 className="mb-4 text-sub font-semibold">
                        <Net name={net.name} />, with real money
                      </h3>
                    )}
                    {limits}
                  </div>
                )
              })}
            </div>
          </Stop>
        )}

        {/* The latest payments, from the log that actually carries this rail. */}
        <Band id="payments" tone="ink">
          <PaymentTrack
            title="The latest payments."
            text={
              (shown.length > 1 || rail === 'celo') && (
                <>
                  {shown.length > 1 && <p>Press a token to see its receipt.</p>}
                  {rail === 'celo' && (
                    <Link to="/celo-proof" className={cn(linkClass, 'mt-1 inline-flex min-h-11 items-center')}>
                      See more payments on Celo
                    </Link>
                  )}
                </>
              )
            }
            payments={shown}
            empty={
              !sales ? (
                <Waiting>{noAnswer ? 'The list of payments gave no answer just now. This page asks again every minute.' : 'The payments are read live. One moment.'}</Waiting>
              ) : !sales.configured ? (
                <Waiting>Nobody can pay us on this network right now. This list fills itself as soon as that changes, and shows a real zero until then.</Waiting>
              ) : (
                <Waiting>No payment on this network yet.</Waiting>
              )
            }
          >
            {sales?.configured && (
              <p className="mt-6 max-w-[68ch] text-small text-foreground/80">
                {sales.plainBasis}{' '}
                {rail === 'celo' && (
                  <>
                    <Link to="/celo-payment" className={linkClass}>
                      The live page
                    </Link>{' '}
                    compares each payment from outside with the public record.{' '}
                  </>
                )}
                Payments from our own wallets are marked as our own wherever the list can tell. So are payments from an address we gave up: it is not ours any more, and it never counts as somebody else.
              </p>
            )}
          </PaymentTrack>
        </Band>

        {season?.who}

        {/* The third Stellar sprint: three deliverables, their status and the links that show it. Not read
            from our service on purpose (lib/stellar-readiness.ts), so it stands in the saved page and reads
            the same when the service gives no answer. */}
        {rail === 'stellar' && <StellarSow3Evidence />}

        {/* The vaults that keep their limit on this network, read again on every load. */}
        {rail === 'stellar' && (
          <Stop
            id="vaults"
            tone="violet"
            title="Vaults that keep a limit."
            text={
              <>
                <p>A vault is a locked box for an agent&apos;s money. It pays only within the limits its owner has set. These are read live each time you open this page.</p>
                <p>
                  The two main vaults are ours, and we hold their owner keys. You can also{' '}
                  <Link to="/stellar?network=testnet" className={linkClass}>
                    set one up with test money
                  </Link>{' '}
                  that opens with your own fingerprint, face or device code. We never hold that key.
                </p>
              </>
            }
          >
            <StellarVaultsLive />
          </Stop>
        )}

        {/* Settled payments for each receiving account, with the ones we only passed on kept apart. The block
            reads its own list and says so when that list gives no answer. */}
        {rail === 'stellar' && !failure && (
          <Stop id="receipts" tone="white" title={RECEIPT_WORDS.title} text={<p>{RECEIPT_WORDS.text}</p>}>
            <StellarSellerReceipts />
          </Stop>
        )}

        <Stop id="check" tone="lilac" title="Check any of it yourself." text={<p>You do not have to take our word for it.</p>}>
          <ol className="grid gap-[var(--gap)]">
            {CHECK_STEPS.map((step, i) => (
              <li key={step.what} className="rise grid gap-x-6 gap-y-2 rounded-card bg-card p-6 text-body sm:grid-cols-[2.5rem_minmax(0,1fr)]" style={nth(i)}>
                <span aria-hidden="true" className="text-title font-semibold text-accent">{i + 1}</span>
                <span className="min-w-0">
                  <span className="block font-semibold">{step.what}</span>
                  <span className="mt-1 block text-foreground/80">
                    {step.how}
                    {'circle' in step && sales?.sales.some((s) => s.via) && step.circle}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </Stop>

        {/* Everything we recorded, word for word, and how each log counts. It arrives from the backend, so it
            is not in the saved page. */}
        {proof && (
          <ForDevelopers aside="The full record">
            <Folds>
              <Fold size="sm" title="What counts as a payment here">
                {sales?.configured ? (
                  <>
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
                  </>
                ) : (
                  <p>No payment rail is configured for this chain on the backend right now, or its settlement log has not answered yet.</p>
                )}
              </Fold>
              {season?.measures}
              {rail === 'stellar' && <StellarSow2Evidence sow2={proof.sow2} networks={proof.networks} state="ready" onRetry={load} />}
              <Fold size="sm" id="ledger" title="The story in short">
                <p>{proof.lede}</p>
                <p className="mt-3">Agent ownership and contract code are re-read live from the chain on each load; payments come from the settlement logs.</p>
              </Fold>
              {proof.networks.map((net) => (
                <Fold key={net.chain} size="sm" className="[&>div]:max-w-none" title={<>Show the full ledger: {net.name}</>} aside={plural(net.artifactsLinked.length, 'transaction', 'transactions')}>
                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <NetworkChip net={net} />
                      <span className="break-all font-mono text-small">{net.caip2}</span>
                    </div>
                  </div>
                  <p className="mt-4">{net.summary}</p>

                  {/* The agent, and whether the chain still agrees with what we recorded. */}
                  {net.agent && (
                    <div className="mt-8">
                      <div className="flex flex-wrap items-center gap-3">
                        <h3 className="text-sub font-semibold text-foreground">Agent #{net.agent.tokenId}</h3>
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
                    <div className="mt-8 rounded-card bg-warn/10 p-6">
                      <div className="flex flex-wrap items-center gap-3">
                        <h3 className="text-sub font-semibold text-foreground">Former agent #{net.formerAgent.tokenId}</h3>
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
                          <li key={c.address} className="border-b border-border py-4 text-small last:border-0">
                            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span className="text-body font-medium text-foreground">{c.name}</span>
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

                  {/* The limits as the service sends them. The page above says them in plain words. */}
                  <Fold size="sm" title="What this does not prove, word for word" aside={String(net.caveats.length)}>
                    <ul className="flex list-disc flex-col gap-3 pl-5 [overflow-wrap:anywhere]">
                      {net.caveats.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  </Fold>

                  {/* The transactions. */}
                  <Fold size="sm" title="Transactions" aside={String(net.artifactsLinked.length)}>
                    <ul>
                      {net.artifactsLinked.map((a) => (
                        <li key={a.txHash} className="border-b border-border py-4 text-small last:border-0">
                          <span className="block text-body font-medium leading-snug text-foreground [overflow-wrap:anywhere]">{a.label}</span>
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
              <Fold size="sm" title="How to check the record">
                <ol className="grid list-decimal gap-3 pl-5">
                  {proof.howToVerify.map((h) => (
                    <li key={h} className="[overflow-wrap:anywhere]">{h}</li>
                  ))}
                </ol>
              </Fold>
            </Folds>
          </ForDevelopers>
        )}
      </main>
      <SiteFooter call={{ title: 'Know who gets the money before you pay.', to: '/contact', label: 'Talk to us', second: { href: '/how-it-works', label: 'See how it works' } }} />
    </ThemeScope>
  )

  return rail === 'arc' ? <ArcSeasonProgress>{page}</ArcSeasonProgress> : page(null)
}
