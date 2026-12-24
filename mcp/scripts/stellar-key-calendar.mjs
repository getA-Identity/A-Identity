#!/usr/bin/env node
/**
 * The Stellar key and balance calendar: everything that runs out on a date or at a
 * balance, as ONE table, on both networks.
 *
 *   - agent key expiries, where the contract has them: every published vault carries a
 *     session key expiry on chain (0 means the owner set none)
 *   - x402 fee payer XLM balances (the accounts the LIVE backend reports), and the vault
 *     operator's XLM where that is a different account
 *   - vault USDC balances
 *   - the rent dates: the live-until ledger of every entry the journey depends on, from
 *     the same read as the rent watch (stellar-vault-archival.mjs)
 *
 * The thresholds are THRESHOLDS in stellar-ops-lib.mjs and nowhere else. The table is
 * Markdown, so the weekly job writes it straight into its summary.
 *
 * Read-only: ledger entry reads, simulations, Horizon account reads and the backend's
 * public status endpoint. No signer, no secret.
 *
 *   node mcp/scripts/stellar-key-calendar.mjs
 *
 * Exit codes: 0 every gating row is fine, 1 a gating row is under its threshold or past
 * its date, 2 a gating row could not be read. Rows marked "report" never gate.
 */
import { createStellarAdapter } from '../dist/chains/index.js'
import { STELLAR_CHAINS, THRESHOLDS, human, publishedVaults, railAccounts, readRentEntries, xlmBalance } from './stellar-ops-lib.mjs'

const rows = []
const row = (network, item, subject, value, threshold, due, status) => rows.push({ network, item, subject, value, threshold, due, status })
const short = (id) => (id.length > 16 ? `${id.slice(0, 6)}...${id.slice(-4)}` : id)
const day = (ms) => new Date(ms).toISOString().slice(0, 10)

let rail = null
let railError = null
try {
  rail = await railAccounts()
} catch (e) {
  railError = e instanceof Error ? e.message : String(e)
}

for (const chain of STELLAR_CHAINS) {
  const net = chain.caip2
  const adapter = createStellarAdapter(chain)
  const token = chain.settlementTokens?.[0]
  const operators = new Map()

  // Agent keys and vault balances, from one read of each vault.
  for (const v of publishedVaults(chain)) {
    const gate = v.flagship
    try {
      const s = await adapter.readVault(v.id)
      operators.set(s.operator, v.label)
      const expiry = Number(s.sessionKeyExpiry)
      if (!expiry) {
        row(net, 'agent key expiry', `${v.label} ${short(v.id)}, operator ${short(s.operator)}`, 'none set on chain', `${THRESHOLDS.agentKeyWarnDays} days before`, 'no date', 'ok')
      } else {
        const left = (expiry * 1000 - Date.now()) / 86400000
        const status = left <= 0 ? 'EXPIRED' : left < THRESHOLDS.agentKeyWarnDays ? 'ALERT' : 'ok'
        row(net, 'agent key expiry', `${v.label} ${short(v.id)}, operator ${short(s.operator)}`, `${left.toFixed(1)} days left`, `${THRESHOLDS.agentKeyWarnDays} days before`, day(expiry * 1000), gate || status === 'ok' ? status : `${status} (report)`)
      }
      if (token) {
        const low = BigInt(s.balanceRaw) <= BigInt(Math.round(THRESHOLDS.flagshipVaultMinUsdc * 10 ** token.decimals))
        row(net, 'vault balance', `${v.label} ${short(v.id)}`, `${human(s.balanceRaw, token.decimals)} ${token.symbol}`, gate ? `above ${THRESHOLDS.flagshipVaultMinUsdc} ${token.symbol}` : 'none', 'top up when low', gate ? (low ? 'ALERT' : 'ok') : 'report')
      }
    } catch (e) {
      row(net, 'vault state', `${v.label} ${short(v.id)}`, `unreadable: ${(e instanceof Error ? e.message : String(e)).slice(0, 80)}`, '', '', gate ? 'UNREADABLE' : 'report')
    }
  }

  // Fee payers and operators.
  const minXlm = THRESHOLDS.feePayerMinXlm[net]
  const accounts = new Map()
  const feePayer = rail?.get(net)?.feePayer
  if (feePayer) accounts.set(feePayer, `x402 fee payer (${rail.get(net).feePayerVar ?? 'variable not reported'})`)
  else row(net, 'fee payer XLM', 'x402 fee payer', railError ? `status endpoint unreadable: ${railError.slice(0, 60)}` : 'the backend reports none for this network', `${minXlm} XLM`, '', railError ? 'UNREADABLE' : 'ALERT')
  for (const [op, label] of operators) if (/^G/.test(op) && !accounts.has(op)) accounts.set(op, `operator of the ${label}`)
  for (const [account, role] of accounts) {
    const gate = account === feePayer
    try {
      const bal = await xlmBalance(chain, account)
      const low = !bal.found || bal.xlm < minXlm
      row(net, gate ? 'fee payer XLM' : 'operator XLM', `${role} ${short(account)}`, bal.found ? `${bal.xlm} XLM` : 'no account on this network', gate ? `${minXlm} XLM` : 'none', 'top up when low', gate ? (low ? 'ALERT' : 'ok') : 'report')
    } catch (e) {
      row(net, gate ? 'fee payer XLM' : 'operator XLM', `${role} ${short(account)}`, `unreadable: ${(e instanceof Error ? e.message : String(e)).slice(0, 60)}`, gate ? `${minXlm} XLM` : 'none', '', gate ? 'UNREADABLE' : 'report')
    }
  }

  // Rent dates.
  for (const r of await readRentEntries(chain)) {
    const subject = r.kind === 'code' ? r.subject : `${r.subject} ${short(r.id)}`
    const tag = (s) => (r.gate || s === 'ok' ? s : `${s} (report)`)
    if (r.state === 'live') row(net, `rent: ${r.kind}`, subject, `ledger ${r.liveUntil}, ${r.days.toFixed(1)} days`, `${THRESHOLDS.rentWarnDays} days`, r.date, tag(r.days < THRESHOLDS.rentWarnDays ? 'ALERT' : 'ok'))
    else if (r.state === 'unreadable') row(net, `rent: ${r.kind}`, subject, `unreadable: ${String(r.error).slice(0, 60)}`, `${THRESHOLDS.rentWarnDays} days`, '', tag('UNREADABLE'))
    else row(net, `rent: ${r.kind}`, subject, r.state === 'archived' ? 'archived (restored by the next call)' : 'no entry on this network', `${THRESHOLDS.rentWarnDays} days`, 'lapsed', tag('ALERT'))
  }
}

console.log(`Stellar key and balance calendar, read ${new Date().toISOString()} (live reads; ${THRESHOLDS.closeSeconds}s per ledger assumed for dates)`)
console.log('')
console.log('| Network | Item | Subject | Value | Alert threshold | Date | Status |')
console.log('|---|---|---|---|---|---|---|')
for (const r of rows) console.log(`| ${r.network} | ${r.item} | ${r.subject} | ${r.value} | ${r.threshold} | ${r.due} | ${r.status} |`)
console.log('')

const gatingBad = rows.filter((r) => r.status === 'ALERT' || r.status === 'EXPIRED')
const unreadable = rows.filter((r) => r.status === 'UNREADABLE')
const reported = rows.filter((r) => /\(report\)$/.test(r.status))
console.log(`rows ${rows.length}: alerting ${gatingBad.length}, unreadable ${unreadable.length}, past a threshold but report-only ${reported.length}`)
for (const r of gatingBad) console.log(`ALERT: ${r.network} ${r.item}: ${r.subject}: ${r.value}`)
for (const r of unreadable) console.log(`UNREADABLE: ${r.network} ${r.item}: ${r.subject}: ${r.value}`)
process.exit(unreadable.length ? 2 : gatingBad.length ? 1 : 0)
