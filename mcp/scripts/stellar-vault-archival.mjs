#!/usr/bin/env node
/**
 * The rent watch: how long every ledger entry the Stellar journey depends on has left
 * before it archives, on both networks.
 *
 * Audit finding A2-04. A Soroban ledger entry has a TTL. This script used to read one entry
 * per network, the flagship vault's INSTANCE, and a vault needs more than that to answer a
 * call: the CODE entry its instance points at, and its USDC BALANCE entry on the settlement
 * token, each with a clock of its own. On 2026-12 the pubnet code entry was the one closest
 * to lapsing, and nothing here was watching it. It now reads, for every Stellar chain in the
 * registry (mcp/scripts/stellar-ops-lib.mjs readRentEntries):
 *
 *   - every published vault: instance, the code behind it, and its USDC balance entry
 *   - the code entry new vaults instantiate against (spendVaultWasmHash)
 *   - when the registry names a smart account: the account code, both verifier instances
 *     and the code behind each, and the instance of any smart account that owns a vault
 *
 * What archival is NOT: a brick. A2 proved by test, and CAP-0066 has done it on-chain since
 * protocol 23, that an archived Persistent or Instance entry is restored WITH ITS VALUE
 * rather than returning None. What it costs is rent on the next call, which now restores
 * the entry inside itself, and an operator who does not know it is coming. A TEMPORARY
 * entry, which is what the day bucket is, is deleted permanently rather than archived.
 *
 * Two ways an entry's life gets longer, and they are not the same:
 *   - a writing call on the vault runs `bump_instance`, which extends the INSTANCE only once
 *     its remaining life is under the contract's 60-day threshold (verified 2026-08-25: a
 *     real set_frozen(false) landed with 134 days left and `live until` did not move);
 *   - a permissionless ExtendFootprintTTL (`stellar contract extend`) extends ANY entry at
 *     any time, from any funded account, with no authority over the contract. That is how
 *     the pubnet instance, code and balance entries were extended in December 2026, and it
 *     is the extension policy in docs/chains/stellar-operations.mdx.
 *
 * An archived entry still comes back from getLedgerEntries, with a lapsed liveUntilLedgerSeq
 * (read live on 2026-09-15); it is printed as ARCHIVED, never as a countdown.
 *
 *   node mcp/scripts/stellar-vault-archival.mjs                  # both networks, 45 days
 *   node mcp/scripts/stellar-vault-archival.mjs --warn-days 30   # exit 1 when closer
 *
 * Read-only. Exit codes: 0 every gating entry is live beyond the window, 1 a gating entry
 * is archived, missing or inside the window, 2 an entry could not be read or the arguments
 * are wrong. Entries of a vault only a release receipt names (an old rehearsal) are printed
 * and never gate.
 */
import { STELLAR_CHAINS, THRESHOLDS, readRentEntries, rentVerdict } from './stellar-ops-lib.mjs'

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? fallback : process.argv[i + 1]
}
const WARN_DAYS = Number(arg('warn-days', THRESHOLDS.rentWarnDays))
if (!Number.isFinite(WARN_DAYS) || WARN_DAYS < 0) {
  // A missing value used to become NaN, and every comparison against NaN is false, so the
  // warning could never fire while the flag looked set.
  console.error('--warn-days needs a number of days, for example --warn-days 45')
  process.exit(2)
}

if (STELLAR_CHAINS.length === 0) {
  console.error('No Stellar chain in the registry.')
  process.exit(2)
}

let worst = 0
for (const chain of STELLAR_CHAINS) {
  const rows = await readRentEntries(chain)
  const ledger = rows.find((r) => r.latestLedger)?.latestLedger ?? '(unread)'
  console.log(`${chain.caip2}  ledger now ${ledger}  (${THRESHOLDS.closeSeconds}s per ledger assumed)`)
  for (const r of rows) {
    const tag = r.gate ? '' : '  [reported only]'
    const id = r.kind === 'code' ? '' : `  ${r.id}`
    console.log(`  ${r.kind.padEnd(8)} ${r.subject}${id}${tag}`)
    if (r.state === 'live') {
      const flag = r.days < WARN_DAYS ? `  WARNING: under ${WARN_DAYS} days` : ''
      console.log(`           live until ledger ${r.liveUntil}, about ${r.days.toFixed(1)} days, archives around ${r.date}${flag}`)
    } else if (r.state === 'archived') {
      console.log(`           ARCHIVED (live until ${r.liveUntil ?? 'not reported'}). Its value is kept; the next call restores it and pays the rent.`)
    } else if (r.state === 'missing') {
      console.log('           NO ENTRY. Not deployed on this network, or reset or pruned beyond what the RPC returns.')
    } else {
      console.log(`           UNREADABLE: ${r.error}`)
    }
    console.log(`           whose: ${r.whose}. extends: ${r.pays}.`)
  }
  const v = rentVerdict(rows, WARN_DAYS)
  if (v.earliest) {
    console.log(`  earliest gating expiry: ${v.earliest.kind} ${v.earliest.subject}, ledger ${v.earliest.liveUntil}, about ${v.earliest.days.toFixed(1)} days (${v.earliest.date})`)
  }
  if (v.code === 2) console.log(`  RED: ${v.unreadable.length} gating entr${v.unreadable.length === 1 ? 'y' : 'ies'} could not be read, so this run proves nothing about them.`)
  if (v.gone.length) console.log(`  RED: ${v.gone.length} gating entr${v.gone.length === 1 ? 'y is' : 'ies are'} archived or missing.`)
  if (v.close.length) console.log(`  RED: ${v.close.length} gating entr${v.close.length === 1 ? 'y is' : 'ies are'} within ${WARN_DAYS} days of archival. Extend with: stellar contract extend (see docs/chains/stellar-operations.mdx).`)
  if (v.code === 0) console.log(`  ok: every gating entry has more than ${WARN_DAYS} days left.`)
  console.log('')
  worst = Math.max(worst, v.code)
}

if (worst === 2) console.error('At least one entry could not be read.')
else if (worst === 1) console.error(`At least one entry is archived, missing or within ${WARN_DAYS} days of archival.`)
else console.log(`All gating entries on every Stellar network have more than ${WARN_DAYS} days of TTL left.`)
process.exit(worst)
