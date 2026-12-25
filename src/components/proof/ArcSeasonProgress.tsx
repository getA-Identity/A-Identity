/**
 * The Arc Acceleration Season block on /proof/arc.
 *
 * Circle judges Deliverable 2 on progress against each success metric with current
 * numbers, links to on-chain evidence and usage so far, with external activity counted
 * apart from our own. Everything here arrives from GET /api/arc/season, which the backend
 * counts from the two settlement logs on every request (mcp/src/arc/arc-season.ts). Nothing is
 * copied into the frontend, so there is no second number to go stale.
 *
 * The cost of that is stated rather than hidden: the prerendered snapshot cannot reach the
 * backend, so the snapshot and a cold backend both say that the numbers load live and where
 * from, instead of an invented row or a claim about the backend that is not true when it is read.
 *
 * The component reads the numbers once and hands the page two parts. `who` is for a buyer: our own
 * use and everybody else's side by side, in plain words, because that is the first question a
 * reader has. `measures` is for a reviewer and stands in the page's part for developers: each
 * measure is one line, what was asked, how far it got, and a short rail with the token as far
 * along as the count is, with the evidence inside the line.
 */
import { useCallback, useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { short } from '../../lib/format'
import { Band, BandHead, nth } from '../site/Band'
import { Fold, Folds } from '../site/Fold'
import { Notice } from '../site/Notice'
import { Coin, Rail } from '../site/Rail'
import { RollingNumber } from '../site/RollingNumber'
import { BLOCK_TONE, Shelf } from '../site/Shelf'
import { Button } from '../ui/button'
import { isList, isNum, isObj, isStr, maybe, readShape, useSteadyRead } from '../../lib/shape'
import { cn } from '../../lib/utils'
import { Fact, OutLink, Waiting } from './parts'

// incomplete: a log this number reads could not be read, so the count is a lower limit.
// mayIncludeTeamKeys: the flow log could not be read, so the agent key of a vault labeled team, or of the launch-day vault, could be in it: an upper limit.
type Metric = { count: number; target: number; note?: string; incomplete?: boolean; mayIncludeTeamKeys?: boolean }
type RailTotals = { checks: number; usd: number }
type UsageSide = {
  checks: number
  usd: number
  wallets: string[]
  activeDays: string[]
  byRail: { gateway: RailTotals; facilitator: RailTotals }
}
type WalletRow = {
  wallet: string
  team?: string
  // Whether anyone has said whose it is, and which other paying wallets are tied to it. A backend from before these sends neither.
  identity?: 'team' | 'not-team' | 'not-identified'
  // The day the founder said a wallet is not a team wallet. A backend from before it sends none, and the label then names no day.
  notTeamSaidOn?: string
  linkedWith?: string[]
  checks: number
  usd: number
  firstTs: string
  lastTs: string
  activeDays: string[]
}
type VaultItem = {
  address: string
  owner: string
  // A backend from before the label sends no such field, and the line then names no kind.
  ownerKind?: 'team' | 'external' | 'unstated'
  deployTx: string
  deployedAt: string
  note: string
  explorerUrl: string
  deployExplorerUrl: string
  // What the owner's wallet signed. A backend from before these sends none of the three.
  freezeTxs?: ActionTx[]
  withdrawTxs?: ActionTx[]
  actionsRead?: { state: 'complete' | 'reading' | 'unreadable'; scannedToBlock: string | null; reason?: string }
}
type ActionTx = { txHash: string; block: string; explorerUrl: string }
type LinkEvidence = { txHash?: string; url?: string; what: string; explorerUrl: string | null }
/** Who stands behind the vault count. A backend from before it sends none, and the line does not appear. */
type VaultOwners = {
  distinct: number
  // null when a list or log behind it could not be read: then it is no ceiling.
  parties: number | null
  summary: string
  linked: { owners: string[]; vaults: string[]; tracedOn: string; confidence: string; note: string; evidence: LinkEvidence[] }[]
  alsoPaid: { vaults: string[]; wallets: string[]; checks: number; note: string }[]
}
/** Who stands behind the external checks. A backend from before it sends none, and the line does not appear. */
type Payers = {
  wallets: number
  parties: number | null
  summary: string
  linked: { wallets: string[]; checks: number; team?: string; tracedOn: string; confidence: string; note: string; evidence: LinkEvidence[] }[]
}
type LinkGroup = { wallets: string[]; tracedOn: string; confidence: string; note: string; evidence: LinkEvidence[] }
type OurSideLink = { kind: 'ours' | 'disclosed' | 'none-found'; note: string; evidence: LinkEvidence[] }
/** The hand trace behind the links. A backend from before it sends none, and the section does not appear. */
type LinkedWallets = { tracedOn: string; reads: string; groups: LinkGroup[]; ourSide: OurSideLink[]; limits: string[] }
type RefusalItem = {
  kind: string
  txHash?: string
  evidenceUrl?: string
  at: string
  note: string
  explorerUrl: string | null
  /** Why the payee is one of our own wallets, when it is. */
  payeeInternal?: string
}
type FlowItem = {
  checkNonce: string
  payee: string
  outcome: 'paid' | 'refused'
  txHash?: string
  evidenceUrl?: string
  at: string
  explorerUrl: string | null
  payeeInternal?: string
  /** On an external flow: the payee is tied to the wallet that paid for the check. */
  payeeTiedToPayer?: boolean
  // A backend from before these sends none of them, and the row then shows what it has.
  recordUrl?: string
  vaultKind?: 'launch-day' | 'owner-held' | 'other' | 'not-recorded'
  checkSettlement?: { outcome: string; readFrom: 'gateway-log' | 'flow-record'; batchTx?: string; batchExplorerUrl?: string }
}
type LogRead = { readable: boolean; rows: number; reason?: string; skipped?: { flowId: string | null; reason: string }[] }
type WeekRow = {
  weekStart: string
  weekEnd: string
  inProgress: boolean
  checks: number
  activeWallets: string[]
  activeDays: string[]
  returningWallets: string[]
}

type SeasonReport = {
  asOf: string
  network: string
  program: { name: string; deliverable2Due: string; milestone1Due: string; milestone2Due: string }
  // flows is the verify-then-pay flow log; a backend from before it sends no such field.
  logs: { gateway: LogRead; facilitator: LogRead; flows?: LogRead }
  // A backend from before the trace sends no such field.
  linkedWallets?: LinkedWallets
  usage: { basis: string; internal: UsageSide; external: UsageSide & { byWallet: WalletRow[]; mayIncludeTeamKeys?: boolean } }
  milestone1: {
    title: string
    due: string
    vaults: Metric & { items: VaultItem[]; ownerActions?: { freezes: number; withdrawals: number; vaultsNotFullyRead: number }; owners?: VaultOwners }
    // linked and unlinked arrive with the flow count; a backend from before it sends neither,
    // and its count is every Gateway check, so the row is labeled by which one answered.
    // unlinked is null when a log it needs could not be read, because then nobody can say.
    checks: Metric & { internal: number; external: number; linked?: { paid: number; refused: number }; unlinked?: number | null; internalPayee?: number; refusedPayees?: number; items?: FlowItem[] }
    // byKind arrives with the count by kind. From a backend before it, count is the list's length.
    refusals: Metric & { items: RefusalItem[]; byKind?: Record<string, number> }
    evidence: string
  }
  milestone2: {
    title: string
    due: string
    externalTeamsLive: Metric
    externalChecks: Metric & { payers?: Payers }
    teamActiveOnSeveralDays: Metric
    publicReference: Metric
    unattributed: { wallets: number; checks: number; note: string }
    // A backend from before it sends no such field, and the card lists none.
    externalFlows?: { count: number; items: FlowItem[]; note: string }
  }
  afterProgram: {
    activeExternalWallets: Metric & { windowDays: number; parties?: number | null; linkedSummary?: string }
    // A backend from before it sends no such field, and the table does not appear.
    weekly?: { incomplete?: boolean; weeks: WeekRow[]; repeatWallets: string[]; repeatTeams: string[]; note: string }
    note: string
  }
  note: string
}

type LoadState = 'loading' | 'unreachable' | 'missing' | 'ready'

const isMetric = (m: unknown) => isObj(m) && isNum(m.count) && isNum(m.target)
const isSide = (s: unknown) =>
  isObj(s) && isNum(s.checks) && isNum(s.usd) && isList(s.wallets, isStr) && isList(s.activeDays, isStr) && isObj(s.byRail) && isObj(s.byRail.gateway) && isObj(s.byRail.facilitator)
const isFlows = (l: unknown) => isList(l, (f) => isObj(f) && isStr(f.at) && isStr(f.payee))
/** Every part the two blocks draw. A report without one of them counts as a read that failed. */
const isSeason = (v: unknown) => {
  if (!isObj(v) || !isStr(v.asOf) || !isObj(v.program) || !isObj(v.logs) || !isObj(v.usage) || !isObj(v.milestone1) || !isObj(v.milestone2) || !isObj(v.afterProgram)) return false
  const { logs, usage, milestone1: m1, milestone2: m2, afterProgram: after } = v
  return (
    isObj(logs.gateway) &&
    isObj(logs.facilitator) &&
    maybe(logs.flows, (f) => isObj(f) && maybe(f.skipped, isList)) &&
    isSide(usage.internal) &&
    isSide(usage.external) &&
    isList((usage.external as { byWallet?: unknown }).byWallet, (w) => isObj(w) && isStr(w.wallet) && isList(w.activeDays, isStr)) &&
    [m1.vaults, m1.checks, m1.refusals, m2.externalTeamsLive, m2.externalChecks, m2.teamActiveOnSeveralDays, m2.publicReference, after.activeExternalWallets].every(isMetric) &&
    isList((m1.vaults as { items?: unknown }).items, (i) => isObj(i) && isStr(i.address) && isStr(i.owner)) &&
    maybe((m1.vaults as { owners?: unknown }).owners, (o) => isObj(o) && isList(o.linked) && isList(o.alsoPaid)) &&
    maybe((m1.checks as { items?: unknown }).items, isFlows) &&
    isList((m1.refusals as { items?: unknown }).items) &&
    maybe((m2.externalChecks as { payers?: unknown }).payers, (p) => isObj(p) && isList(p.linked)) &&
    isObj(m2.unattributed) &&
    maybe(m2.externalFlows, (f) => isObj(f) && isFlows(f.items)) &&
    maybe(v.linkedWallets, (l) => isObj(l) && isList(l.groups) && isList(l.ourSide) && isList(l.limits, isStr)) &&
    maybe(after.weekly, (w) => isObj(w) && isList(w.weeks))
  )
}

const SEASON_PATH = '/api/arc/season'
const SEASON_URL = `https://a-identity.xyz${SEASON_PATH}`
const REFRESH_MS = 60_000

const usd = (n: number) => `$${n}`
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** What a count reads as when a log behind it could not be read: never a plain number it cannot stand behind. */
const countLabel = (m: Metric) => {
  if (m.incomplete && m.mayIncludeTeamKeys) return `about ${m.count}`
  if (m.incomplete) return m.count === 0 ? 'not readable' : `at least ${m.count}`
  return m.mayIncludeTeamKeys ? `at most ${m.count}` : String(m.count)
}

/**
 * One measure: the label, the count and its target on the line, and the token on its rail. Opened,
 * the sentence a reader needs first (lead), then the detail, then the reason while the count is 0
 * or cannot be trusted (with keepNote, always), then the evidence itself.
 */
function MetricRow({ label, metric, lead, detail, keepNote, children }: { label: string; metric: Metric; lead?: string; detail?: string; keepNote?: boolean; children?: React.ReactNode }) {
  const pct = metric.target > 0 ? Math.min(100, Math.round((metric.count / metric.target) * 100)) : 0
  const met = metric.count >= metric.target && !metric.mayIncludeTeamKeys
  return (
    <Fold
      title={
        <span className="block">
          <span className="flex items-end justify-between gap-x-5">
            <span className="min-w-0 text-body leading-snug">{label}</span>
            <span className="shrink-0 text-right">
              <span className="text-title font-semibold tabular-nums">{countLabel(metric)}</span>
              <span className="ml-2 text-small font-normal opacity-85">of {metric.target}</span>
            </span>
          </span>
          <span
            className="relative mt-3 block h-10"
            role="progressbar"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={metric.target}
            aria-valuenow={Math.min(metric.count, metric.target)}
          >
            <span className="absolute inset-x-0 bottom-0 block"><Rail height={10} /></span>
            <span className="absolute bottom-[9px] block h-[30px] w-[30px]" style={{ left: `calc((100% - 30px) * ${pct / 100})` }}><Coin size={30} className="h-full w-full" /></span>
            {met && <span className="absolute bottom-[15px] left-0 inline-flex items-center gap-1.5 text-small font-medium text-ok"><Check size={16} strokeWidth={2.5} aria-hidden="true" />Target met</span>}
          </span>
        </span>
      }
    >
      {lead && <p className="font-semibold leading-snug text-foreground">{lead}</p>}
      {detail && <p className={cn('leading-relaxed', lead && 'mt-3')}>{detail}</p>}
      {(metric.count === 0 || metric.incomplete || keepNote) && metric.note && (
        <p className={cn('text-small leading-relaxed [overflow-wrap:anywhere]', (lead || detail) && 'mt-3')}>{metric.note}</p>
      )}
      {children}
    </Fold>
  )
}

/** What the page puts where a buyer looks, and what it puts in the part for developers. */
export type SeasonParts = { who: ReactNode; measures: ReactNode }

function MilestoneCard({ id, title, due, children }: { id: number; title: string; due: string; children: React.ReactNode }) {
  return (
    <div className="rise lg:col-span-6" style={nth(id - 1)}>
      {/* Both titles have room for two lines, so the two lists start on one line. */}
      <h3 className="max-w-[30ch] text-sub font-semibold lg:min-h-[2.4em]">{title}</h3>
      <p className="mt-3 text-small text-foreground/80">Milestone {id}, target date {due}</p>
      <Folds className="mt-6">{children}</Folds>
    </div>
  )
}

/** The sum over the vaults, beside the count. A backend from before it sends none, and the row then adds nothing. While a vault is still being read it is a lower limit, and says so. */
function ownerActionsLine(a?: { freezes: number; withdrawals: number; vaultsNotFullyRead?: number }): string | undefined {
  return a ? `${plural(a.freezes, 'freeze', 'freezes')} and ${plural(a.withdrawals, 'withdrawal', 'withdrawals')} signed by an owner wallet${a.vaultsNotFullyRead ? ' so far' : ''}` : undefined
}

/** One kind of owner action on one vault: its hashes, or that none was found, said only when the whole chain was read. */
function OwnerActionLine({ label, none, txs, complete }: { label: string; none: string; txs: ActionTx[]; complete: boolean }) {
  if (txs.length === 0) return complete ? <div>{none}</div> : null
  return (
    <div>
      {label}:{' '}
      {txs.map((t, i) => (
        <span key={t.txHash}>
          {i > 0 && ', '}
          <OutLink href={t.explorerUrl}>{short(t.txHash)}</OutLink>
        </span>
      ))}
    </div>
  )
}

/** What this vault's owner did, in plain words, and how much of the chain that rests on. */
function VaultOwnerActions({ vault }: { vault: VaultItem }) {
  const read = vault.actionsRead
  if (!read) return null
  const complete = read.state === 'complete'
  return (
    <div className="mt-1.5">
      <OwnerActionLine label="Frozen by the owner's wallet" none="Not frozen by the owner's wallet yet." txs={vault.freezeTxs ?? []} complete={complete} />
      <OwnerActionLine label="USDC taken out by the owner's wallet" none="No USDC taken out by the owner's wallet yet." txs={vault.withdrawTxs ?? []} complete={complete} />
      {read.state === 'reading' && <div>Still reading this vault's history from the chain{read.scannedToBlock ? ` (up to block ${read.scannedToBlock} so far)` : ''}, so there may be more.</div>}
      {read.state === 'unreadable' && <div>Could not read all of this vault's history just now, so there may be more: {read.reason ?? 'no reason given'}.</div>}
    </div>
  )
}

/** A link's note and how strong it is, in the open, and the transactions behind it one click down, each one a reader can open. */
function LinkLine({ tracedOn, confidence, note, evidence }: { tracedOn: string; confidence: string; note: string; evidence: LinkEvidence[] }) {
  return (
    <div className="mt-1.5">
      <p>
        {note} {confidence} Traced by hand on {tracedOn}, not read live.
      </p>
      <details className="mt-1">
        <summary className="min-h-11 cursor-pointer content-center font-medium text-foreground underline underline-offset-4">
          {evidence.length === 1 ? 'The transaction behind this link' : `The ${evidence.length} transactions behind this link`}
        </summary>
        <ul className="mt-1 flex flex-col gap-2.5">
          {evidence.map((e, i) => (
            <li key={e.txHash ?? e.url ?? i}>
              {e.what} {e.explorerUrl ? <OutLink href={e.explorerUrl}>{e.txHash ? short(e.txHash) : 'open'}</OutLink> : null}
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}

/** Which owner wallets the chain links, each link with what it rests on. The count of vaults and wallets is the row's own lead, above its note. */
function VaultOwnersLine({ owners }: { owners: VaultOwners }) {
  if (owners.linked.length === 0 && owners.alsoPaid.length === 0) return null
  return (
    <div className="mt-5 text-small leading-relaxed [overflow-wrap:anywhere]">
      {owners.linked.map((l) => (
        <LinkLine key={l.owners.join(',')} tracedOn={l.tracedOn} confidence={l.confidence} note={l.note} evidence={l.evidence} />
      ))}
      {owners.alsoPaid.map((p) => (
        <p key={p.wallets.join(',')} className="mt-3">
          {p.note}
        </p>
      ))}
    </div>
  )
}

/** Which paying wallets are linked, so no one wallet reads as one person. The count of wallets and parties is the row's own lead, above its note. */
function PayersLine({ payers }: { payers: Payers }) {
  if (payers.linked.length === 0) return null
  return (
    <div className="mt-5 text-small leading-relaxed [overflow-wrap:anywhere]">
      {payers.linked.map((l) => (
        <div key={l.wallets.join(',')} className="mt-3">
          <p className="font-mono text-foreground">
            {l.wallets.map((w) => short(w)).join(' and ')}
            {l.team && <span className="font-sans font-semibold"> {l.team}</span>}
            <span className="font-sans">, {plural(l.checks, 'check', 'checks')}</span>
          </p>
          <LinkLine tracedOn={l.tracedOn} confidence={l.confidence} note={l.note} evidence={l.evidence} />
        </div>
      ))}
    </div>
  )
}

const OUR_SIDE_LABEL: Record<OurSideLink['kind'], string> = {
  ours: 'Ours, labeled',
  disclosed: 'Disclosed',
  'none-found': 'Looked for and not found',
}

/** What the hand trace found between what is counted and our own side, and everything else it tied together. */
function LinkedWalletsSection({ data }: { data: LinkedWallets }) {
  return (
    <Fold title="Linked wallets, and links to our side" aside={`traced ${data.tracedOn}`}>
      <p className="[overflow-wrap:anywhere]">{data.reads}</p>
      <ul className="mt-5 flex flex-col gap-4 text-small leading-relaxed [overflow-wrap:anywhere]">
        {data.ourSide.map((item) => (
          <li key={item.note}>
            <span className="font-semibold text-foreground">{OUR_SIDE_LABEL[item.kind]}:</span> {item.note}{' '}
            {item.evidence.map((e, i) => (
              <span key={e.txHash ?? e.url ?? i}>
                {i > 0 && '; '}
                {e.what} {e.explorerUrl ? <OutLink href={e.explorerUrl}>{e.txHash ? short(e.txHash) : 'open'}</OutLink> : null}
              </span>
            ))}
          </li>
        ))}
      </ul>
      <h4 className="mt-7 font-semibold text-foreground">How far the trace goes</h4>
      <ul className="mt-2 flex list-disc flex-col gap-2 pl-5 text-small leading-relaxed [overflow-wrap:anywhere]">
        {data.limits.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {data.groups.length > 0 && (
        <Fold size="sm" className="mt-5 border-t" title={<>Every group of wallets the trace tied together, outside the named teams' own wallets ({data.groups.length})</>}>
          <ul className="flex flex-col gap-6 text-small leading-relaxed [overflow-wrap:anywhere]">
            {data.groups.map((g) => (
              <li key={g.wallets.join(',')}>
                <div className="font-mono text-foreground">{g.wallets.map((w) => short(w)).join(', ')}</div>
                <LinkLine tracedOn={g.tracedOn} confidence={g.confidence} note={g.note} evidence={g.evidence} />
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </Fold>
  )
}

const FLOW_VAULT_LABEL: Record<NonNullable<FlowItem['vaultKind']>, string> = {
  'launch-day': 'the launch-day vault A-Identity deployed, retired since 2026-11-11',
  'owner-held': 'owner-held vault',
  other: 'another vault',
  'not-recorded': 'no vault on record',
}

/** One flow, traceable both ways: the record of the check and verdict, the check's batch, the payment. */
function FlowLine({ f }: { f: FlowItem }) {
  const record = f.recordUrl ?? f.evidenceUrl
  const check = f.checkSettlement
  return (
    <li className="border-b border-border py-3 text-small leading-relaxed last:border-0">
      <span className="tabular-nums">{f.at.slice(0, 16).replace('T', ' ')} UTC</span>{' '}
      <span className={`font-semibold ${f.outcome === 'paid' ? 'text-ok' : 'text-foreground'}`}>{f.outcome}</span> payee {short(f.payee)}
      {f.payeeInternal ? (
        <span className="font-semibold text-foreground"> ({f.payeeInternal})</span>
      ) : (
        f.payeeTiedToPayer && <span className="font-semibold text-foreground"> (the payee is tied to the wallet that paid for the check)</span>
      )}
      {f.vaultKind && <span>, {FLOW_VAULT_LABEL[f.vaultKind]}</span>}{' '}
      {record && <OutLink href={record}>flow record</OutLink>}{' '}
      {check?.batchExplorerUrl ? (
        <OutLink href={check.batchExplorerUrl}>Gateway batch</OutLink>
      ) : (
        check && <span>check {check.outcome}{check.outcome === 'credited' ? ', no batch hash read yet' : ''}</span>
      )}{' '}
      {f.explorerUrl && <OutLink href={f.explorerUrl}>transaction</OutLink>}
    </li>
  )
}

/** Every flow the count stands on, closed by default: a reviewer can open any one of the hundred. */
function FlowList({ items, title = 'Every flow, newest first' }: { items: FlowItem[]; title?: string }) {
  const newestFirst = [...items].sort((a, b) => b.at.localeCompare(a.at))
  return (
    <Fold size="sm" className="mt-5 border-t" title={title} aside={String(items.length)}>
      <ul className="max-h-[26rem] overflow-y-auto pr-2">
        {newestFirst.map((f) => (
          <FlowLine key={f.checkNonce} f={f} />
        ))}
      </ul>
    </Fold>
  )
}

/** External use per UTC week: small, and it says which wallets came back. */
function WeeklyTable({ weeks }: { weeks: WeekRow[] }) {
  return (
    <div className="proof-scroll mt-5" tabIndex={0} role="region" aria-label="External use per week">
      <table className="w-full min-w-[36rem] text-left text-small leading-snug">
        <caption className="sr-only">External use per UTC week</caption>
        <thead>
          <tr className="border-b border-border text-foreground/75">
            <th scope="col" className="py-2.5 pr-4 font-medium">Week (UTC)</th>
            <th scope="col" className="py-2.5 pr-4 font-medium">External checks</th>
            <th scope="col" className="py-2.5 pr-4 font-medium">Active wallets</th>
            <th scope="col" className="py-2.5 pr-4 font-medium">Active days</th>
            <th scope="col" className="py-2.5 font-medium">Came back from an earlier week</th>
          </tr>
        </thead>
        <tbody className="tabular-nums text-foreground/90">
          {weeks.map((w) => (
            <tr key={w.weekStart} className="border-b border-border last:border-0">
              <td className="py-3 pr-4">
                {w.weekStart} to {w.weekEnd}
                {w.inProgress && <span className="text-foreground/75"> (so far)</span>}
              </td>
              <td className="py-3 pr-4">{w.checks}</td>
              <td className="py-3 pr-4">{w.activeWallets.length}</td>
              <td className="py-3 pr-4">{w.activeDays.length}</td>
              <td className="py-3">{w.returningWallets.length > 0 ? w.returningWallets.map((a) => short(a)).join(', ') : 'none'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function UsageCell({ title, caption, side, parties, tone }: { title: string; caption: string; side: UsageSide; parties?: number | null; tone: 'accent' | 'card' }) {
  const rows: [string, string][] = [
    ['Paid in all', usd(side.usd)],
    ['Wallets', typeof parties === 'number' && parties < side.wallets.length ? `${side.wallets.length}, held by at most ${parties} payers` : String(side.wallets.length)],
    ['Days with a payment', String(side.activeDays.length)],
  ]
  return (
    <li>
      <div className={cn('rise h-full rounded-t-panel px-6 pb-5 pt-6 sm:px-8 sm:pb-6 sm:pt-8', BLOCK_TONE[tone])}>
        <h3 className="text-sub font-semibold">{title}</h3>
        <p className="mt-4 text-figure font-semibold tabular-nums">
          <RollingNumber value={side.checks.toLocaleString('en-US')} />
        </p>
        <p className="mt-4 max-w-[38ch] text-small opacity-85 md:max-lg:min-h-[3em]">{caption}</p>
        <dl className="mt-6">
          {rows.map(([k, v]) => (
            <div key={k} className="flex min-h-12 items-center justify-between gap-x-4 border-t border-border py-2 text-small">
              <dt className="opacity-85">{k}</dt>
              <dd className="text-right font-medium tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </li>
  )
}

/** A timestamp to the minute, so two dates a few hours apart read as what they are. */
const utcMinute = (ts: string) => {
  const t = Date.parse(ts)
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 16).replace('T', ' ') : ts
}

/** The flow row's small print, leaving out whatever a log that could not be read would make false. */
function flowDetail(c: SeasonReport['milestone1']['checks']): string | undefined {
  if (c.incomplete && c.count === 0) return undefined
  const linked = c.linked as { paid: number; refused: number }
  const payees = c.internalPayee
    ? ` (${c.internalPayee} pay or name a payee that is ours or retired: our own wallet, our own agent, the vault's own key, or an address A-Identity retired; refused flows name ${plural(c.refusedPayees ?? 0, 'distinct payee', 'distinct payees')})`
    : ''
  const rest = c.incomplete ? '' : `; ${c.unlinked ?? 0} internal checks with nothing linked; ${c.external} external checks count under M2`
  return `${linked.paid} paid, ${linked.refused} refused${payees}${rest}`
}

function WalletLine({ w }: { w: WalletRow }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1 border-b border-border py-3.5 text-small leading-relaxed last:border-0">
      <span className="font-mono text-foreground" title={w.wallet}>
        {short(w.wallet)}
        {w.team && <span className="ml-2 font-sans font-semibold"> {w.team}</span>}
        {w.identity === 'not-team' && <span className="ml-2 font-sans text-foreground/80"> not a team wallet, on the founder's word{w.notTeamSaidOn ? ` of ${w.notTeamSaidOn}` : ''}</span>}
        {w.identity === 'not-identified' && <span className="ml-2 font-sans text-foreground/80"> not identified</span>}
        {w.linkedWith && w.linkedWith.length > 0 && (
          <span className="ml-2 font-sans text-foreground/80"> linked with {w.linkedWith.map((a) => short(a)).join(', ')}</span>
        )}
      </span>
      <span className="tabular-nums">
        {plural(w.checks, 'check', 'checks')}, {usd(w.usd)}, {plural(w.activeDays.length, 'day', 'days')}
        {w.activeDays.length > 1 && `: ${utcMinute(w.firstTs)} to ${utcMinute(w.lastTs)} UTC`}
      </span>
    </li>
  )
}

/** The checks of each side by the log they came from, for whoever compares them with the raw logs. */
const byLog = (side: UsageSide) => `Gateway ${side.byRail.gateway.checks}, facilitator ${side.byRail.facilitator.checks}`

/** The two lists of payments, as a buyer would name them. */
const LIST_NAME = { gateway: 'payments through Circle', facilitator: 'payments made to us directly' } as const

export default function ArcSeasonProgress({ children }: { children: (parts: SeasonParts) => ReactNode }) {
  const [report, setReport] = useState<SeasonReport | null>(null)
  const [state, setState] = useState<LoadState>('loading')

  const read = useCallback(
    (live: () => boolean) =>
      readShape<SeasonReport>(SEASON_PATH, isSeason)
        .then((data) => {
          if (!live()) return
          setReport(data)
          setState('ready')
        })
        .catch((e: unknown) => {
          if (!live()) return
          const code = (e as { status?: number }).status
          // A failed refresh keeps the last good report on screen; only a page with none says so.
          setState((s) => (s === 'ready' ? s : code === 404 || code === 501 ? 'missing' : 'unreachable'))
        }),
    [],
  )
  const load = useSteadyRead(read, REFRESH_MS)

  const m1 = report?.milestone1
  const m2 = report?.milestone2
  const external = report?.usage.external
  const after = report?.afterProgram.activeExternalWallets
  const weekly = report?.afterProgram.weekly
  const skippedFlows = report?.logs.flows?.skipped ?? []
  const settlementsUnreadable = report ? !report.logs.gateway.readable || !report.logs.facilitator.readable : false
  const settlementLogsDown = report ? (['gateway', 'facilitator'] as const).filter((l) => !report.logs[l].readable) : []
  // The flow log is not a settlement log: what it holds is flows, and its being down can make the external numbers too high.
  const flowLogDown = Boolean(report?.logs.flows && !report.logs.flows.readable)

  const waiting = state === 'loading' ? 'The numbers are read live. One moment.' : null

  const who = (
    <Band id="season" stand={Boolean(report)}>
      <BandHead
        id="arc-season"
        title={(external?.checks ?? 0) > 0 ? 'Other people pay here too.' : 'Who pays here.'}
        lede="The checks paid for on Arc since it opened, ours and everybody else's. They are counted again each time you open this page."
      />

      {!report && waiting && <Waiting>{waiting}</Waiting>}

      {!report && !waiting && (
        <Notice
          action={
            state === 'unreachable' ? (
              <Button variant="secondary" onClick={load}>
                Try again
              </Button>
            ) : undefined
          }
        >
          {state === 'missing'
            ? 'Our service answered without these numbers. We show none rather than old ones.'
            : 'These numbers could not be read just now. This page asks again every minute, and until then we show none rather than old ones.'}
        </Notice>
      )}

      {report && m2 && external && (
        <>
          <div className="mb-[var(--head)] grid gap-3 empty:hidden">
            {settlementLogsDown.length > 0 && (
              <Notice tone="careful">
                The list of {settlementLogsDown.map((l) => LIST_NAME[l]).join(' and the list of ')} could not be read just now, so what it holds is missing from the numbers below until it answers.
              </Notice>
            )}
            {external.mayIncludeTeamKeys && (
              <Notice tone="careful">One more list could not be read just now. Without it a wallet of ours could be counted as somebody else&apos;s, so the numbers for others could be too high.</Notice>
            )}
          </div>

          <Shelf cols={2} label="Paid checks on Arc, ours and everybody else's">
            <UsageCell tone="accent" title="Paid by others" caption={external.mayIncludeTeamKeys ? 'Wallets we do not control. Until our other list answers, one of our own could be among them.' : 'Wallets we do not control.'} side={external} parties={m2.externalChecks.incomplete ? undefined : m2.externalChecks.payers?.parties} />
            <UsageCell tone="card" title="Paid by us" caption="Our own buying wallets. Marked, never hidden." side={report.usage.internal} />
          </Shelf>
        </>
      )}
    </Band>
  )

  const measures = (
    <Fold size="sm" title="Arc Acceleration Season, measure by measure" className="[&>div]:max-w-none [&>div]:pr-0">
      <p>
        Progress against the success metrics Circle set on 2026-10-19, read from the settlement logs on every load
        {report ? '.' : ` from GET /api/arc/season. ${state === 'loading' ? 'They have not loaded yet.' : 'They could not be read just now.'}`}
      </p>
      {report && m1 && m2 && external && after && (
        <>
          <div className="mt-6 grid gap-3 empty:hidden">
            {settlementLogsDown.length > 0 && (
              <Notice tone="careful">
                The {settlementLogsDown.join(' and ')} log could not be read on this request, so what it holds is missing from every
                number below until it answers.
              </Notice>
            )}

            {flowLogDown && (
              <Notice tone="careful">
                The verify-then-pay flow log could not be read on this request, so the flows it holds are missing from the flow and
                refusal counts below until it answers.
                {external.mayIncludeTeamKeys && ' The agent key of a vault labeled team, or of the launch-day vault, is known from that log, so it could be counted as external, and the external numbers below could be too high.'}
              </Notice>
            )}

            {skippedFlows.length > 0 && (
              <Notice tone="careful">
                {`${plural(skippedFlows.length, 'flow record', 'flow records')} could not be read and ${skippedFlows.length === 1 ? 'is' : 'are'} not counted below: `}
                {skippedFlows.map((row) => (row.flowId ? short(row.flowId) : 'a row with no id')).join(', ')}.
              </Notice>
            )}
          </div>
          <dl className="mt-6">
            <Fact label="Internal checks by log">{byLog(report.usage.internal)}</Fact>
            <Fact label="External checks by log">{byLog(external)}</Fact>
          </dl>
          <div className="mt-10">
            <div className="grid-12 items-start !gap-y-14">
              <MilestoneCard id={1} title={m1.title} due={m1.due}>
                {/* The note names the launch-day vault and why it is not counted, which stays true at any count. */}
                {/* The lead says it first: how many vaults, how many owner wallets and how many of them are linked, without hiding the count. */}
                <MetricRow label="Owner-held vaults deployed by the owner's own wallet" metric={m1.vaults} keepNote lead={m1.vaults.items.length > 0 ? m1.vaults.owners?.summary : undefined} detail={ownerActionsLine(m1.vaults.ownerActions)}>
                {m1.vaults.owners && m1.vaults.items.length > 0 && <VaultOwnersLine owners={m1.vaults.owners} />}
                {m1.vaults.items.length > 0 && (
                  <Fold size="sm" className="mt-5 border-t" title="Every vault" aside={String(m1.vaults.items.length)}>
                    <ul>
                      {m1.vaults.items.map((v) => (
                        <li key={v.address} className="border-b border-border py-4 text-small leading-relaxed last:border-0 [overflow-wrap:anywhere]">
                          <OutLink href={v.explorerUrl}>{short(v.address)}</OutLink> owner {short(v.owner)}
                          {(v.ownerKind === 'team' || v.ownerKind === 'external') && <span className="font-semibold text-foreground"> ({v.ownerKind})</span>}
                          {v.ownerKind === 'unstated' && <span className="font-semibold text-foreground"> (owner not identified)</span>}, deployed{' '}
                          <OutLink href={v.deployExplorerUrl}>{v.deployedAt}</OutLink>
                          {v.note && <div className="mt-1.5">{v.note}</div>}
                          <VaultOwnerActions vault={v} />
                        </li>
                      ))}
                    </ul>
                  </Fold>
                )}
                </MetricRow>
                {m1.checks.linked ? (
                  // The note says these are our own runs and through which vault, which stays true at any count.
                  <MetricRow label="Verify-then-pay flows through Circle Gateway" metric={m1.checks} keepNote detail={flowDetail(m1.checks)}>
                    {m1.checks.items && m1.checks.items.length > 0 && <FlowList items={m1.checks.items} />}
                  </MetricRow>
                ) : (
                  <MetricRow
                    label="Verify-then-pay checks through Circle Gateway"
                    metric={m1.checks}
                    detail={`${m1.checks.internal} internal, ${m1.checks.external} external`}
                  />
                )}
                <MetricRow
                  label="Refusals anyone can inspect, one of each kind"
                  metric={m1.refusals}
                  keepNote
                  detail={m1.refusals.byKind && !m1.refusals.incomplete ? `${m1.refusals.byKind['vault-policy-on-chain'] ?? 0} reverted on chain, ${m1.refusals.byKind['deny-before-signing'] ?? 0} DENY stopped before signing` : undefined}
                >
                  {m1.refusals.items.length > 0 && (
                    <ul className="mt-5 border-t border-border">
                      {/* One of each kind reads as the commitment; the rest are in the flow list above. */}
                      {m1.refusals.items.filter((r, i, all) => all.findIndex((x) => x.kind === r.kind) === i).map((r) => (
                        <li key={`${r.kind}-${r.at}-${r.evidenceUrl ?? r.txHash ?? ''}`} className="border-b border-border py-4 text-small leading-relaxed last:border-0 [overflow-wrap:anywhere]">
                          <span className="font-mono text-foreground">{r.kind}</span> {r.note}{' '}
                          {r.payeeInternal && <span className="font-semibold text-foreground">Our own probe: {r.payeeInternal}. </span>}
                          {r.explorerUrl ? (
                            <OutLink href={r.explorerUrl}>{short(r.txHash ?? '')}</OutLink>
                          ) : r.evidenceUrl ? (
                            <OutLink href={r.evidenceUrl}>flow record</OutLink>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </MetricRow>
              </MilestoneCard>

              <MilestoneCard id={2} title={m2.title} due={m2.due}>
                {/* Every note stays: each says what its row means, which reads stronger than it is without it. */}
                <MetricRow label="External teams live on Arc Mainnet" metric={m2.externalTeamsLive} keepNote />
                {/* The note says who stands behind the checks and when a paying wallet also owns a vault, so it stays past 0. */}
                <MetricRow label="Paid checks from wallets we do not control" metric={m2.externalChecks} keepNote lead={m2.externalChecks.count > 0 ? m2.externalChecks.payers?.summary : undefined}>
                {m2.externalChecks.payers && m2.externalChecks.count > 0 && <PayersLine payers={m2.externalChecks.payers} />}
                </MetricRow>
                {/* The note states the dates, because two UTC dates can be hours apart. */}
                <MetricRow label="External team active on several days" metric={m2.teamActiveOnSeveralDays} keepNote />
                {/* The note says what the reference is, because a count with nothing to open reads stronger than it is. */}
                <MetricRow label="External integration referenced in public" metric={m2.publicReference} keepNote />
                {m2.externalFlows && (
                  <Fold size="sm" title="Verify-then-pay flows by others" aside={String(m2.externalFlows.count)}>
                    <p>{m2.externalFlows.note}</p>
                    {m2.externalFlows.items.length > 0 && <FlowList items={m2.externalFlows.items} title="External flows, newest first" />}
                  </Fold>
                )}
              </MilestoneCard>
            </div>
          </div>
          <Folds className="mt-10">
            <Fold title="Who paid: every outside wallet" aside={plural(external.byWallet.length, 'wallet', 'wallets')}>
              {external.byWallet.length === 0 ? (
                <p>
                  {settlementsUnreadable
                    ? 'None found in the logs that could be read on this request, which says nothing about the one that could not.'
                    : 'No external payment yet: every check settled on Arc Mainnet so far came from our own wallets.'}
                </p>
              ) : (
                <ul>
                  {external.byWallet.map((w) => (
                    <WalletLine key={w.wallet} w={w} />
                  ))}
                </ul>
              )}
              {m2.unattributed.wallets > 0 && <p className="mt-4 text-small">{m2.unattributed.note}</p>}
            </Fold>

            {report.linkedWallets && <LinkedWalletsSection data={report.linkedWallets} />}

            <Fold title="After the program" aside={`${countLabel(after)} of ${after.target}`}>
            <p>
              After the program: {countLabel(after)} / {after.target} external wallets active in the last {after.windowDays} days.
            </p>
            <p className="mt-4">{report.afterProgram.note}</p>
            {weekly && (
              <>
                <h4 className="mt-7 font-semibold text-foreground">Weekly usage</h4>
                <p className="mt-2">{weekly.note}</p>
                {weekly.weeks.length > 0 && <WeeklyTable weeks={weekly.weeks} />}
              </>
            )}
            </Fold>

            <Fold title="How these numbers are counted" aside={report.asOf.slice(0, 10)}>
              <p>{report.note}</p>
              <p className="mt-4 [overflow-wrap:anywhere]">{report.usage.basis}</p>
              <dl className="mt-4">
                <Fact label="Read at">{report.asOf}</Fact>
                <Fact label="Deliverable 2 was due">{report.program.deliverable2Due}</Fact>
                <Fact label="The same as JSON">
                  <OutLink href={SEASON_URL}>GET /api/arc/season</OutLink>
                </Fact>
              </dl>
            </Fold>
          </Folds>
        </>
      )}
    </Fold>
  )

  return <>{children({ who, measures })}</>
}
