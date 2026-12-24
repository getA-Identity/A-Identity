/**
 * The Arc vaults this page can offer without anyone typing an address: ours from the provenance
 * ledger (generated into src/lib/arc-ledger.ts, and GET /api/proof/arc for the details) and the
 * owner-held ones Milestone 1 counts (GET /api/arc/season).
 *
 * No address is typed into the frontend. A vault the backend lists shows up here on its next
 * deploy, and the paste box reads any vault whether or not the backend is awake. The launch-day
 * vault is labelled for what it is wherever it appears, backend awake or not, with the custody the
 * ledger records: A-Identity deployed it, its owner is the former operating wallet, an address
 * A-Identity retired on 2026-11-11 because someone else holds its key, so the vault is retired, not
 * ours any more, and not owner-held. ("ours" below is the ledger's kind for it, not a claim.)
 */
import { getAddress, isAddress, type Address } from 'viem'
import { apiFetch, readJson } from '../api'
import { ledgerKnownVaults } from './ours'
import { sweepSaysFrom, type SweepSays } from './vault-count'
import { arcChainFor } from './vault-read'

export type KnownVault = {
  /** CAIP-2. */
  network: string
  address: Address
  kind: 'ours' | 'owner-held'
  deployTx?: string
  deployedAt?: string
  /** For an owner-held vault: the owner key it was listed with. */
  owner?: string
  /** For an owner-held vault: whose wallet that key is. */
  ownerKind?: 'team' | 'external' | 'unstated'
  note?: string
}

export type KnownVaults = {
  vaults: KnownVault[]
  /** Addresses of keys the ledger names as ours, per CAIP-2, lowercased. No retired address is among them. */
  ourKeys: Record<string, string[]>
  /** Set when the owner-held list could not be read; ours still shows, from the build. */
  partial: string | null
  /** True until the backend has been asked, while only what the build knows is listed. */
  loading?: boolean
  /** The season report has answered or failed, so what this list says about owner-held vaults can be used. */
  ownerHeldRead?: boolean
}

/** What the page shows on its first render: the build's own list, with the backend still to ask. */
export function seededKnownVaults(): KnownVaults {
  return { ...ledgerKnownVaults(), partial: null, loading: true }
}

type ProofNetwork = {
  caip2?: string
  agent?: { owner?: string }
  contractsLinked?: { name?: string; address?: string; note?: string }[]
  artifactsLinked?: { kind?: string; label?: string; txHash?: string; date?: string }[]
  accountsLinked?: { address?: string; custody?: string }[]
}

type SeasonReport = {
  network?: string
  logs?: { admittedVaults?: { readable?: boolean } }
  milestone1?: { vaults?: { items?: { address?: string; owner?: string; ownerKind?: 'team' | 'external' | 'unstated'; deployTx?: string; deployedAt?: string; note?: string }[] } }
}

const addr = (a: unknown): Address | null => (typeof a === 'string' && isAddress(a, { strict: false }) ? getAddress(a) : null)

async function getJson<T>(path: string, onWaking?: () => void): Promise<T | null> {
  try {
    const res = await apiFetch(path, { retries: 2, timeoutMs: 20_000, onWaking })
    if (!res.ok) return null
    return await readJson<T>(res)
  } catch {
    return null
  }
}

/** Whether the server's own search for vaults is running. A read that failed says nothing about it. */
export async function readSweepSays(): Promise<SweepSays> {
  return sweepSaysFrom(await getJson<unknown>('/api/arc/vaults'))
}

/**
 * Everything the backend lists. onOwnerHeldRead hears the owner-held list as soon as the season
 * report has answered: whether a vault counts has nothing to do with /api/proof/arc, which re-reads
 * chains live and can take far longer.
 */
export async function listKnownVaults(onWaking?: () => void, onOwnerHeldRead?: (k: KnownVaults) => void): Promise<KnownVaults> {
  const proofRead = getJson<{ networks?: ProofNetwork[] }>('/api/proof/arc', onWaking)
  const seasonRead = getJson<SeasonReport>('/api/arc/season', onWaking)
  void seasonRead.then((season) => onOwnerHeldRead?.({ ...knownFrom(null, season), loading: true, ownerHeldRead: true }))
  const [proof, season] = await Promise.all([proofRead, seasonRead])
  return { ...knownFrom(proof, season), ownerHeldRead: true }
}

function knownFrom(proof: { networks?: ProofNetwork[] } | null, season: SeasonReport | null): KnownVaults {
  // What the build knows comes first, so a backend that does not answer changes no label.
  const seeded = ledgerKnownVaults()
  const vaults: KnownVault[] = seeded.vaults
  const ourKeys = seeded.ourKeys
  for (const n of proof?.networks ?? []) {
    const chain = arcChainFor(n.caip2)
    if (!chain) continue
    const keys = [n.agent?.owner, ...(n.accountsLinked ?? []).filter((a) => a.custody?.startsWith('ours')).map((a) => a.address)]
      .map(addr)
      .filter((a): a is Address => a !== null)
      .map((a) => a.toLowerCase())
    ourKeys[chain.caip2] = [...new Set([...(ourKeys[chain.caip2] ?? []), ...keys])]
    const deploy = (n.artifactsLinked ?? []).find((a) => a.kind === 'deploy' && /AgentSpendPolicy/i.test(a.label ?? ''))
    for (const c of n.contractsLinked ?? []) {
      const a = addr(c.address)
      if (!a || !c.name?.startsWith('AgentSpendPolicy')) continue
      const row: KnownVault = { network: chain.caip2, address: a, kind: 'ours', deployTx: deploy?.txHash, deployedAt: deploy?.date, note: c.note }
      const at = vaults.findIndex((x) => x.network === row.network && x.address === row.address)
      if (at >= 0) vaults[at] = row
      else vaults.push(row)
    }
  }
  const seasonChain = arcChainFor(season?.network)
  for (const v of season?.milestone1?.vaults?.items ?? []) {
    const a = addr(v.address)
    if (!a || !seasonChain) continue
    if (vaults.some((x) => x.network === seasonChain.caip2 && x.address === a)) continue
    vaults.push({ network: seasonChain.caip2, address: a, kind: 'owner-held', deployTx: v.deployTx, deployedAt: v.deployedAt, owner: v.owner, ownerKind: v.ownerKind, note: v.note })
  }
  // The report answers with the curated list alone when the admitted list is unreadable, and a list
  // that did not load is no answer about any vault that is not on it.
  const partial = !season
    ? 'the owner-held vaults could not be listed (GET /api/arc/season gave no list)'
    : season.logs?.admittedVaults?.readable === false
      ? 'the admitted vaults could not be listed just now'
      : null
  return { vaults, ourKeys, partial }
}

/** The label every view of the launch-day vault carries, word for word, wherever it appears. */
export const OURS_LABEL = 'Set up by A-Identity, retired on 2026-11-11, and not ours any more.'
export const OURS_DETAIL =
  "Its owner is the former operating wallet, an address A-Identity retired that day. That address is not A-Identity's, and A-Identity does not vouch for it. The owner of a vault can never be changed, so the founder emptied it on 2026-11-11: do not send it USDC. View only here, and not counted as an owner-held vault."
