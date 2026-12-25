/**
 * What a transaction this page handed to a wallet became, and where a vault setup stands,
 * decided from facts the network modules gather, as pure functions.
 *
 * Type-only imports plus vault-rules.ts (which has none), named with its .ts extension, on
 * purpose: mcp/src/repo-checks/frontend-arc-vault.test.ts loads this file straight from src/ through Node's
 * type stripping and feeds it fake receipts, nonces and read-backs. receipt.ts gathers the facts
 * from every RPC and asks this file what they mean. The rules:
 *
 *   - One host's null decides nothing: while no host has a receipt, a transaction is pending.
 *   - A receipt without every expected event is landed-but-not-as-expected, never settled.
 *   - A read-back is taken at the receipt's own block. A read older than the receipt, or one
 *     that failed, never makes anything 'unexpected': it only means asking again.
 *   - This hash's own nonce used by another transaction, with still no receipt for this hash
 *     after a short watch, is a final 'replaced'. Nothing waits forever on a transaction that
 *     can no longer land, and nothing holds the owner's controls behind it.
 *   - A wallet can change the fee this page proposed, and Arc drops a transaction under its fee
 *     floor without a trace. So no host seeing a hash for 30 seconds is said out loud, in plain
 *     words, and the nonce read while preparing is watched too. That nonce is a guess (the wallet
 *     may have given this hash a later one), so its use is never a final 'replaced': the record
 *     stops holding the page as 'untracked', which says it may still land.
 *   - No answer is never a verdict. A host that is rate limited or down has said nothing about the
 *     chain, so only hosts that really answered "not found" can make a transaction unseen or
 *     replaced, and a check too few of them answered ends any watch that was running.
 *   - No funding is offered before the vault's key is bounded in time, and the vault's live
 *     state wins over a record that only says pending.
 *   - An expiry or a funding is prepared only from the setup the slot holds right now, and only
 *     while that is the setup on screen with a read of its own vault.
 */
import type { SetupState, TxRecord } from './pending'
import type { VaultSnapshot } from './vault-read'
import { FEE_FLOOR_WEI, sameAddress } from './vault-rules.ts'

// --- what a receipt must carry ---

export type VaultEventName = 'SessionKeyExpirySet' | 'FrozenSet' | 'PolicyUpdated' | 'OperatorSet' | 'Withdrawn' | 'Paid'

/** One thing a settled receipt must contain. Addresses compare case-insensitively. */
export type Expectation =
  | { kind: 'event'; address: string; eventName: VaultEventName; args: Record<string, string | bigint | boolean> }
  | { kind: 'transfer'; token: string; from: string; to: string; value: bigint }

/** One log decoded against the vault's or the token's ABI: who emitted it, which event, its arguments. */
export type DecodedLog = { address: string; eventName: string; args: Readonly<Record<string, unknown>> }

function argEquals(a: unknown, b: string | bigint | boolean): boolean {
  if (typeof b === 'string') return typeof a === 'string' && sameAddress(a, b)
  return a === b
}

/** Which expectations the decoded logs do NOT meet, as plain descriptions. Empty means all met. */
export function missingFrom(logs: readonly DecodedLog[], expect: readonly Expectation[]): string[] {
  const missing: string[] = []
  for (const x of expect) {
    if (x.kind === 'event') {
      const hit = logs.some(
        (l) => l.eventName === x.eventName && sameAddress(l.address, x.address) && Object.entries(x.args).every(([k, v]) => argEquals(l.args[k], v)),
      )
      if (!hit) missing.push(`a ${x.eventName} event from the vault with the values sent`)
    } else {
      const hit = logs.some(
        (l) =>
          l.eventName === 'Transfer' &&
          sameAddress(l.address, x.token) &&
          argEquals(l.args.from, x.from) &&
          argEquals(l.args.to, x.to) &&
          l.args.value === x.value,
      )
      if (!hit) missing.push('a USDC Transfer of the exact amount between the expected addresses')
    }
  }
  return missing
}

// --- asking every host ---

export type FirstFound<T> = { found: true; value: T; index: number; answered: number; total: number } | { found: false; answered: number; total: number }

/**
 * Every host asked at once, and the first one that has the answer decides. A host saying "not
 * found", or not answering at all, decides nothing: it only counts toward how many were asked
 * (`answered` counts the hosts that said found or not found). So this resolves 'found' as soon
 * as any host has it, whatever the others are still doing, and 'not found' only once every host
 * has had its say. On Arc one host returning null for a receipt that exists is routine.
 */
export function firstFound<T>(asks: readonly Promise<T>[], isNotFound: (e: unknown) => boolean): Promise<FirstFound<T>> {
  const total = asks.length
  return new Promise((resolve) => {
    if (total === 0) {
      resolve({ found: false, answered: 0, total })
      return
    }
    let settled = 0
    let answered = 0
    let done = false
    asks.forEach((ask, index) => {
      ask.then(
        (value) => {
          settled += 1
          answered += 1
          if (done) return
          done = true
          resolve({ found: true, value, index, answered, total })
        },
        (e) => {
          settled += 1
          if (isNotFound(e)) answered += 1
          if (!done && settled === total) {
            done = true
            resolve({ found: false, answered, total })
          }
        },
      )
    })
  })
}

/**
 * Whether enough hosts really answered for "nobody has it" to mean anything: more than half. One
 * host's null is routine on Arc (one mainnet host returned none of 19 receipts that exist), and a
 * host that errored or was rate limited did not answer at all, so a landed transaction can look
 * absent from whichever hosts are left. Below this, nothing is known about the chain.
 */
export function heardEnough(answered: number, total: number): boolean {
  return total > 0 && answered * 2 > total
}

/**
 * Whether the last check left this page knowing nothing about the transaction: too few hosts
 * answered and no receipt is in. firstFound stops at the first host that has the receipt, so a
 * found receipt usually comes with 1 of 4 answered. That host did answer, so a record holding its
 * block is never "the network did not answer", however its read-back is going.
 */
export function saidNothing(r: Pick<TxRecord, 'block'>, answered: number, total: number): boolean {
  return r.block === undefined && !heardEnough(answered, total)
}

// --- a receipt that a host returned ---

/** A receipt, reduced to what a decision needs. The caller checksums contractAddress. */
export type Landed = { success: boolean; block: bigint; feeWei: bigint; host: string; contractAddress: string | null }

/** The vault's state read back at a block, for the writes whose effect can be read back. */
export type ReadBack = { ok: true; block: bigint; sessionKeyExpiry: bigint; balance: bigint } | { ok: false; reason: string }

/**
 * A vault read back against what a deploy asked for: it is exactly that, it is something else,
 * there is no code at the address, or the read itself failed.
 */
export type DeployBack = { status: 'ok' | 'mismatch' | 'no_code' | 'unreadable'; why: string | null }

/**
 * How many read-backs are tried after a receipt arrives. A deploy then falls back to a read at
 * the latest block (receipt.ts); any other write settles on its receipt's events alone, saying so.
 */
export const READ_BACK_TRIES = 6

/** True when the write's effect is read back from the vault before it counts as settled. */
export function needsReadBack(r: TxRecord): boolean {
  if (!r.vault) return false
  if (r.action === 'expiry' || r.action === 'extend' || r.action === 'revoke') return r.expiry !== undefined
  if (r.action === 'fund') return r.amount !== undefined
  return false
}

/** What a landed transaction became, from its receipt, the events it is missing and its read-back. */
export function decideLanded(
  record: TxRecord,
  rc: Landed,
  x: { missing?: readonly string[]; readBack?: ReadBack | null; deploy?: DeployBack | null },
): TxRecord {
  const tries = (record.readBackTries ?? 0) + 1
  const base: TxRecord = { ...record, block: rc.block, feeWei: rc.feeWei, host: rc.host, nonceUsedAt: undefined, unseen: undefined, note: record.unseen ? undefined : record.note }
  if (!rc.success) return { ...base, outcome: 'reverted', note: undefined }

  if (record.action === 'deploy') {
    const created = rc.contractAddress
    if (!created) return { ...base, outcome: 'unexpected', note: 'The receipt names no contract address, so no vault was created.' }
    if (!record.deployArgs)
      return { ...base, outcome: 'unexpected', contractAddress: created, note: 'This page lost what the vault was meant to read back as.' }
    const back = x.deploy
    if (!back || back.status === 'no_code' || back.status === 'unreadable')
      return {
        ...base,
        contractAddress: created,
        outcome: 'pending',
        readBackTries: tries,
        note: 'The receipt is in; reading the new vault back before calling it deployed.',
      }
    if (back.status === 'mismatch')
      return {
        ...base,
        contractAddress: created,
        vault: created,
        outcome: 'unexpected',
        note: `A contract was created but it does not read back as asked: ${back.why ?? 'its values differ'}.`,
      }
    return { ...base, contractAddress: created, vault: created, outcome: 'settled', note: undefined }
  }

  const missing = x.missing ?? []
  if (missing.length)
    return { ...base, outcome: 'unexpected', logsMatched: false, note: `It landed, but the receipt does not carry ${missing.join(', or ')}.` }

  if (needsReadBack(record)) {
    const r = x.readBack
    if (!r || !r.ok || r.block < rc.block) {
      if (tries >= READ_BACK_TRIES)
        return {
          ...base,
          outcome: 'settled',
          logsMatched: true,
          readBackTries: tries,
          note: `The receipt carries the expected event. The vault could not be read back at block ${rc.block} on any RPC, so this rests on the receipt alone.`,
        }
      return {
        ...base,
        outcome: 'pending',
        logsMatched: true,
        readBackTries: tries,
        note: 'The receipt carries the expected event; reading the vault back at its block before calling it settled.',
      }
    }
    if (record.expiry !== undefined && r.sessionKeyExpiry !== record.expiry)
      return {
        ...base,
        outcome: 'unexpected',
        logsMatched: true,
        note: `The event is there, but at block ${r.block} sessionKeyExpiry reads ${r.sessionKeyExpiry}, not ${record.expiry}.`,
      }
    if (record.amount !== undefined && r.balance < record.amount)
      return {
        ...base,
        outcome: 'unexpected',
        logsMatched: true,
        note: `The transfer is there, but at block ${r.block} the vault's balance reads ${r.balance} units, under the ${record.amount} sent.`,
      }
  }
  return { ...base, outcome: 'settled', logsMatched: true, note: undefined }
}

// --- no receipt on any host ---

/** How long this hash's used nonce is watched, with no receipt for the hash, before it counts as replaced. */
export const REPLACED_AFTER_MS = 20_000

/** How long a hash no host has seen waits before the page says the wallet may have changed its fee. */
export const UNSEEN_AFTER_MS = 30_000

/** What the page says at that moment. The receipt adds what to do about it. */
export const UNSEEN_NOTE =
  'No network node has seen this transaction yet. Arc drops a transaction without a trace if its max fee is under 20 gwei, and some wallets change the fee you were shown.'

/** What one check found while no host had a receipt. Every field is optional: a check reads only some. */
export type Unseen = {
  now: number
  /** How many hosts said "no receipt" on this check, of how many were asked. Missing counts as nobody. */
  receipts?: { answered: number; total: number }
  /**
   * The transaction itself, when a host returned it; null when enough hosts answered and none has it;
   * missing when nothing is known. `host` is the one that returned it: the wallet's own node or history
   * is said as the wallet, never as the network.
   */
  tx?: { maxFeePerGas: bigint | null; gasPrice: bigint | null; nonce: number; from: string; host?: string } | null
  /** The sender's mined nonce ('latest'), when read on this check. */
  latestNonce?: number | null
  /** A deploy: what the address its nonce creates reads back as, when read on this check. */
  createdAt?: { address: string; back: DeployBack } | null
}

/** The nonce whose use tells this hash was replaced: the one the chain says this hash carries, never a guess. */
export function watchedNonce(r: TxRecord): number | undefined {
  return r.sent?.nonce
}

/** The nonce a deploy's address comes from: the one the chain says it carries, else the one read when it was prepared. */
export function deployNonce(r: TxRecord): number | undefined {
  return r.sent?.nonce ?? r.nonce
}

/**
 * A write other than a deploy that no host has shown yet: the nonce read when it was prepared, the
 * only way to notice a speed-up that landed. A guess, never proof (see decideUnseen). A deploy has
 * its own proof, the vault at the address its nonce creates.
 */
export function guessedNonce(r: TxRecord): number | undefined {
  return r.action === 'deploy' || r.sent ? undefined : r.nonce
}

/** The fee the wallet really sent, when it differs from the one this page proposed. */
export function walletRepriced(r: TxRecord): boolean {
  const fee = r.sent ? (r.sent.maxFeePerGas ?? r.sent.gasPrice) : null
  return fee !== null && r.proposedMaxFee !== undefined && fee !== r.proposedMaxFee
}

/** One check of a transaction no host has a receipt for. Pending unless the facts make it final. */
export function decideUnseen(record: TxRecord, f: Unseen): TxRecord {
  let next = record
  if (f.tx) {
    const fee = f.tx.maxFeePerGas ?? f.tx.gasPrice
    next = {
      ...next,
      sent: {
        maxFeePerGas: f.tx.maxFeePerGas,
        gasPrice: f.tx.gasPrice,
        nonce: f.tx.nonce,
        belowFloor: fee !== null && fee < FEE_FLOOR_WEI,
        from: f.tx.from,
        ...(f.tx.host !== undefined ? { host: f.tx.host } : {}),
      },
      unseen: undefined,
      note: record.unseen ? undefined : record.note,
    }
    // A watch that began on the nonce read while preparing ends here: the chain now says which
    // nonce this hash carries, and that one decides.
    if (!record.sent && record.nonceUsedAt) next = { ...next, nonceUsedAt: undefined, note: undefined }
  }

  // A vault reading back exactly as asked at the address this nonce creates IS the setup's
  // vault, whichever hash created it: a wallet's speed-up keeps the nonce, so it keeps the address.
  if (record.action === 'deploy' && f.createdAt && f.createdAt.back.status === 'ok')
    return {
      ...next,
      outcome: 'replaced',
      vault: f.createdAt.address,
      contractAddress: f.createdAt.address,
      nonceUsedAt: undefined,
      unseen: undefined,
      note: 'No network node has a receipt for this transaction, but a vault that reads back exactly as asked now exists at the address it would create: your wallet sent a replacement (a speed-up) that landed.',
    }

  // Too few hosts answered, so "no receipt" was not actually said. Nothing below may be decided
  // on this check, and a watch running toward 'replaced' starts over: a rate limit on the receipt
  // calls alone must never turn into a final verdict on a transaction that landed.
  if (!(f.receipts && heardEnough(f.receipts.answered, f.receipts.total)))
    return next.nonceUsedAt ? { ...next, nonceUsedAt: undefined, note: undefined } : next

  // Only the nonce the chain says this hash carries can show it was replaced. A nonce the page
  // read while preparing may have gone to another transaction the wallet had queued first.
  const nonce = watchedNonce(next)
  const used = nonce !== undefined && typeof f.latestNonce === 'number' && f.latestNonce > nonce
  if (used && !next.nonceUsedAt)
    return {
      ...next,
      nonceUsedAt: new Date(f.now).toISOString(),
      note: "Your account has already sent another transaction in this one's place, and no network node has a receipt for this one. If your wallet sped it up or cancelled it, the replacement is what landed. Watching a few more seconds before calling it replaced. Do not sign it again.",
    }

  // Never seen, and the account has sent something with the nonce read while preparing.
  const guess = guessedNonce(next)
  if (guess !== undefined && !next.nonceUsedAt && typeof f.latestNonce === 'number' && f.latestNonce > guess)
    return {
      ...next,
      unseen: undefined,
      nonceUsedAt: new Date(f.now).toISOString(),
      note: 'Your account has sent another transaction since this one was prepared, and no network node has seen this one. If your wallet sped it up or cancelled it, that is what landed. Watching a few more seconds.',
    }

  if (next.nonceUsedAt && f.now - Date.parse(next.nonceUsedAt) >= REPLACED_AFTER_MS) {
    // A hash never seen needs the transaction read to have been answered as well.
    if (guess !== undefined && f.tx !== null) return next
    if (guess !== undefined)
      return {
        ...next,
        outcome: 'untracked',
        likelyReplaced: true,
        nonceUsedAt: undefined,
        note: "Your account's next transaction has landed and no network node has ever seen this one, so your wallet most likely replaced it (a speed-up or a cancel). The vault's state, read again, shows what happened. If it is still in your wallet's queue it can land later: check your wallet's activity before signing anything again.",
      }
    if (record.action !== 'deploy')
      return {
        ...next,
        outcome: 'replaced',
        unseen: undefined,
        note: "Your wallet sent another transaction in its place (a speed-up or a cancel) and no network node has a receipt for this one, so this one can no longer land. The vault's state, read again, shows what happened. Check your wallet's activity before signing anything again.",
      }
    // A deploy is final only once the address its nonce creates has actually been read.
    const at = f.createdAt
    if (at && (at.back.status === 'no_code' || at.back.status === 'mismatch'))
      return {
        ...next,
        outcome: 'replaced',
        unseen: undefined,
        note: `Your wallet sent another transaction in its place, and ${at.address}, the address this one would create, ${
          at.back.status === 'no_code' ? 'holds no contract' : `does not read back as asked (${at.back.why ?? 'its values differ'})`
        }. No vault came out of this transaction. Check your wallet's activity before deploying again.`,
      }
  }

  // Asked on this check (a null, not a check that did not ask), and still nobody has it.
  if (f.tx === null && !next.sent && !next.nonceUsedAt && !next.unseen && f.now - Date.parse(next.submittedAt) >= UNSEEN_AFTER_MS)
    return { ...next, unseen: true, note: UNSEEN_NOTE }
  return next
}

/** The person stopped tracking a transaction no RPC has a receipt for. It may still land. */
export function untracked(r: TxRecord): TxRecord {
  return {
    ...r,
    outcome: 'untracked',
    // The box that said "nobody has seen this" belongs to a pending record, and it hides the note.
    unseen: undefined,
    note: "You stopped tracking this transaction with no receipt seen on any network node. If it is still in your wallet's queue it can land later: check your wallet's activity and the explorer before signing anything again.",
  }
}

/** Track an untracked transaction again, from where it was. */
export function retracked(r: TxRecord): TxRecord {
  return { ...r, outcome: 'pending', note: undefined, nonceUsedAt: undefined, unseen: undefined, likelyReplaced: undefined }
}

// --- the vault setup ---

export type SetupStep = 'form' | 'review' | 'sending' | 'deploying' | 'deploy-failed' | 'expiry' | 'expiry-pending' | 'fund' | 'fund-pending' | 'done'

/** The snapshot, only when it is of this setup's vault on this setup's network. */
export function liveOf(s: SetupState, snapshot: VaultSnapshot | null): VaultSnapshot | null {
  return snapshot && s.vault && sameAddress(snapshot.address, s.vault) && snapshot.network === s.network ? snapshot : null
}

/**
 * Why an expiry or a funding must not be prepared, or null. `shown` is the setup this tab rendered,
 * which the owner reviewed; `held` is what the browser's one slot holds right now, read just before
 * asking. Another tab can forget a setup and start a new one, and this tab's own read may not have
 * caught up, so a write is refused unless all of it is still the same setup and the snapshot about
 * to be used is of that setup's vault on that setup's network.
 */
export function setupDrift(shown: SetupState | null, held: SetupState | null, snapshot: VaultSnapshot | null): string | null {
  const reread = 'Nothing was sent. This page now shows what the browser holds: look it over, then try again.'
  if (!shown || !held) return `This vault setup was forgotten in another tab. ${reread}`
  if (
    held.startedAt !== shown.startedAt ||
    held.network !== shown.network ||
    !sameAddress(held.owner, shown.owner) ||
    !sameAddress(held.vault, shown.vault) ||
    held.sessionSeconds !== shown.sessionSeconds ||
    held.funding !== shown.funding
  )
    return `The vault setup in this browser changed in another tab, so it no longer matches what you reviewed here. ${reread}`
  if (!liveOf(held, snapshot)) return `This page has not read this setup's vault yet. ${reread}`
  return null
}

/** The expiry is set: the live vault says so, or a settled write did and no later read says otherwise. */
export function expirySet(s: SetupState, snapshot: VaultSnapshot | null): boolean {
  const live = liveOf(s, snapshot)
  const tx = s.expiryTx
  const settled = tx?.outcome === 'settled'
  if (!live) return settled
  if (live.sessionKeyExpiry !== 0n) return true
  // A read from before the write's own block cannot overrule its receipt and read-back.
  return settled && tx?.block !== undefined && live.block < tx.block
}

/** A funding whose receipt carried the exact USDC Transfer: done, whatever a later balance reads. */
export function fundingLanded(r: TxRecord | undefined): boolean {
  return Boolean(r && (r.outcome === 'settled' || (r.outcome === 'unexpected' && r.logsMatched === true)))
}

/**
 * A read of the vault from before the funding's own block, so its balance is not the funded one.
 * The receipt and the read can come from different hosts, and the read's host can be a few blocks
 * behind: on Arc testnet that showed "balance 0 USDC" under a funding that had landed.
 */
export function readBeforeFunding(s: SetupState, snapshot: VaultSnapshot | null): boolean {
  const live = liveOf(s, snapshot)
  const block = s.fundTx?.block
  return fundingLanded(s.fundTx) && block !== undefined && live !== null && live.block < block
}

/** A read of the vault from before the expiry's own block, so a 0 it shows is not the vault's state now. */
export function readBeforeExpiry(s: SetupState, snapshot: VaultSnapshot | null): boolean {
  const live = liveOf(s, snapshot)
  const tx = s.expiryTx
  return tx?.outcome === 'settled' && tx.block !== undefined && live !== null && live.block < tx.block
}

/**
 * A funding that left for a wallet and whose fate this page cannot see: replaced by another
 * transaction or no longer tracked. A second funding is offered only after the person confirms.
 */
export function fundingUnresolved(r: TxRecord | undefined): boolean {
  return Boolean(r && (r.outcome === 'replaced' || r.outcome === 'untracked'))
}

/**
 * The same, for the whole setup: the wallet was asked and no hash came back counts too. `pageTx` is
 * the latest transaction from the vault's own page, whose funding can land just the same.
 */
export function fundingInDoubt(s: SetupState, pageTx?: TxRecord | null): boolean {
  return Boolean(s.fundIntent) || fundingUnresolved(s.fundTx) || (pageTx?.action === 'fund' && fundingUnresolved(pageTx))
}

/** Step 3 keeps a transaction from the vault's own page on screen while it is pending, and a funding until it settled. */
export function pageTxOnStep3(r: TxRecord | null | undefined): boolean {
  return Boolean(r && (r.outcome === 'pending' || (r.action === 'fund' && r.outcome !== 'settled')))
}

/** Saved right before the wallet is asked for a funding, so a hash that never comes back still leaves a trace. */
export function fundAsked(s: SetupState, amount: bigint, at: string): SetupState {
  return { ...s, fundIntent: { amount, at } }
}

/** The wallet's hash came back: the intent is over, and a skip pressed while it was open no longer holds. */
export function fundSent(s: SetupState, r: TxRecord): SetupState {
  return { ...s, fundTx: { ...r, action: 'fund' }, fundIntent: undefined, fundSkipped: undefined }
}

/** What counts as the funding having arrived. An amount edited down at step 3 is what was really asked for. */
export function fundTarget(s: SetupState): bigint {
  const asked = s.fundIntent?.amount ?? s.fundTx?.amount
  return asked !== undefined && asked < s.funding ? asked : s.funding
}

/**
 * Where the setup stands. The order is the promise: deploy, then bound the key in time, then
 * fund, and nothing is offered out of that order. The live vault, once read, wins over a record
 * that is only pending, so a dropped transaction cannot hold the setup where it is.
 */
export function setupStep(s: SetupState | null, prepared: boolean, snapshot: VaultSnapshot | null): SetupStep {
  if (!s) return prepared ? 'review' : 'form'
  if (!s.vault) {
    if (!s.deploy) return s.intent ? 'sending' : prepared ? 'review' : 'form'
    if (s.deploy.outcome === 'pending') return 'deploying'
    return 'deploy-failed'
  }
  if (!expirySet(s, snapshot)) return s.expiryTx?.outcome === 'pending' ? 'expiry-pending' : 'expiry'
  if (s.funding <= 0n) return 'done'
  const live = liveOf(s, snapshot)
  if (fundingLanded(s.fundTx) || (live !== null && live.balance >= fundTarget(s))) return 'done'
  // A funding on its way is not skipped, whichever button was pressed while the wallet was open.
  if (s.fundTx?.outcome === 'pending') return 'fund-pending'
  return s.fundSkipped ? 'done' : 'fund'
}

const STAGE: Record<SetupStep, number> = { form: 0, review: 0, sending: 0, deploying: 0, 'deploy-failed': 0, expiry: 1, 'expiry-pending': 1, fund: 2, 'fund-pending': 3, done: 4 }

/**
 * The setup went forward. A wallet failure from an earlier stage says nothing about where it is
 * now: the chain has shown the step landed anyway, so "try again" would only invite a second send.
 * Going back, or staying (a deploy declined at 'sending' falls back to 'review'), keeps the failure.
 */
export function stepMovedOn(from: SetupStep, to: SetupStep): boolean {
  return STAGE[to] > STAGE[from]
}

/**
 * The setup's own transaction still pending on this vault, or null: it holds the vault page's
 * controls exactly as a transaction from that page does, so nothing is signed twice between them.
 */
export function setupTxOn(s: SetupState | null, network: string | null, vault: string | null): { field: 'expiryTx' | 'fundTx'; record: TxRecord } | null {
  if (!s || !network || !vault || s.network !== network || !sameAddress(s.vault, vault)) return null
  if (s.expiryTx?.outcome === 'pending') return { field: 'expiryTx', record: s.expiryTx }
  if (s.fundTx?.outcome === 'pending') return { field: 'fundTx', record: s.fundTx }
  return null
}

/**
 * The setup's funding that ended on this vault with the USDC not seen to arrive, or null. It stays
 * on the vault page, because its note says what can still happen. A skip is the person's answer to
 * it, and a landed funding or a vault that holds the amount settles it.
 */
export function setupFundEndedOn(s: SetupState | null, network: string | null, vault: string | null, snapshot: VaultSnapshot | null): TxRecord | null {
  if (!s || !network || !vault || s.network !== network || !sameAddress(s.vault, vault)) return null
  const r = s.fundTx
  if (!r || r.outcome === 'pending' || fundingLanded(r) || s.fundSkipped) return null
  const live = liveOf(s, snapshot)
  return live !== null && live.balance >= fundTarget(s) ? null : r
}

/** The vault page offers no funding while the setup holds one for this vault at step 3 whose fate is unknown. */
export function setupFundInDoubtOn(s: SetupState | null, network: string | null, vault: string | null, snapshot: VaultSnapshot | null): boolean {
  if (!s || !network || !vault || s.network !== network || !sameAddress(s.vault, vault)) return false
  return fundingInDoubt(s) && setupStep(s, false, snapshot) === 'fund'
}

/** A record written into the setup; a deploy that settled or was replaced into a vault names the vault. */
export function withRecord(s: SetupState, field: 'deploy' | 'expiryTx' | 'fundTx', r: TxRecord): SetupState {
  const next: SetupState = { ...s, [field]: r }
  if (field === 'deploy' && r.vault && (r.outcome === 'settled' || r.outcome === 'replaced')) next.vault = r.vault
  return next
}

/**
 * The contract a finished deploy's receipt named, whether or not it read back as the setup asked.
 * It exists and the connected owner deployed it, so a vault that is not what was asked for is
 * never treated as no vault at all. A reverted deploy created nothing, whatever a receipt says.
 */
export function createdContract(s: SetupState | null): string | null {
  const d = s?.deploy
  if (!d || d.outcome === 'pending' || d.outcome === 'reverted') return null
  return d.contractAddress ?? null
}

/**
 * How a deploy ended when it left the setup with no vault to continue with:
 *   - 'contract': a receipt named a contract that did not read back as asked. It stays in the setup.
 *   - 'no-vault': a revert, or a receipt with no contract address. The only case that means no vault.
 *   - 'untracked': no receipt seen and the person stopped tracking it. It can still land.
 *   - 'replaced': this hash can no longer land; what replaced it is not known from here.
 */
export type DeployEnd = { kind: 'contract'; address: string } | { kind: 'no-vault' } | { kind: 'untracked' } | { kind: 'replaced' }

export function deployEnd(s: SetupState | null): DeployEnd | null {
  const d = s?.deploy
  if (!s || s.vault || !d || d.outcome === 'pending') return null
  const address = createdContract(s)
  if (address) return { kind: 'contract', address }
  if (d.outcome === 'untracked') return { kind: 'untracked' }
  if (d.outcome === 'replaced') return { kind: 'replaced' }
  return { kind: 'no-vault' }
}

/** The address a deploy from this setup created or would create, when it is known: where to look before deploying again. */
export function predictedVault(s: SetupState): string | null {
  return s.vault ?? createdContract(s) ?? s.deploy?.predicted ?? s.intent?.predicted ?? null
}

/**
 * What the vault page must warn about for a setup this browser holds, or null:
 *   - 'sending': the wallet was asked to deploy and no hash ever came back,
 *   - 'deploying': the deploy has a hash and no receipt yet,
 *   - 'untracked': the person stopped tracking the deploy, which can still land,
 *   - 'unbounded': a vault exists, or a contract a receipt named, and no expiry has been seen to land.
 * A deploy that reverted, or whose nonce went to another transaction, left no contract to warn about.
 */
export function setupAlert(s: SetupState | null, snapshot: VaultSnapshot | null): 'sending' | 'deploying' | 'untracked' | 'unbounded' | null {
  if (!s) return null
  if (!s.vault) {
    if (!s.deploy) return s.intent ? 'sending' : null
    if (s.deploy.outcome === 'pending') return 'deploying'
    const created = createdContract(s)
    if (created) {
      const onScreen = snapshot !== null && sameAddress(snapshot.address, created) && snapshot.network === s.network
      return onScreen && snapshot.sessionKeyExpiry !== 0n ? null : 'unbounded'
    }
    return s.deploy.outcome === 'untracked' ? 'untracked' : null
  }
  return expirySet(s, snapshot) ? null : 'unbounded'
}

/**
 * Where a deploy with no vault yet may still create one, and what that vault must read back as:
 * the wallet was asked and no hash came back, or the person stopped tracking the hash. Null when
 * there is nothing to look for (no deploy in flight, or one that is final without a vault).
 */
export function vaultToLookFor(s: SetupState | null): { predicted: string; deployArgs: NonNullable<TxRecord['deployArgs']> } | null {
  if (!s || s.vault) return null
  if (!s.deploy) return s.intent ? { predicted: s.intent.predicted, deployArgs: s.intent.deployArgs } : null
  if (s.deploy.outcome !== 'untracked') return null
  const predicted = s.deploy.contractAddress ?? s.deploy.predicted ?? s.intent?.predicted
  const deployArgs = s.deploy.deployArgs ?? s.intent?.deployArgs
  return predicted && deployArgs ? { predicted, deployArgs } : null
}
