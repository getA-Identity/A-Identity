#!/usr/bin/env node
/**
 * Event alerts for the Stellar vaults we publish, and for the x402 fee payers.
 *
 * Run every 30 minutes by .github/workflows/stellar-alerts.yml. It reads, and only reads:
 *
 *   - contract events of every published vault (the chain registry plus the receipts under
 *     soroban/releases), on both networks, and raises an alert on
 *       frozen_set              the owner called set_frozen
 *       withdrawn               the owner called withdraw
 *       policy_updated          the owner called set_policy
 *       operator_set            the owner replaced the operator key
 *       session_key_expiry_set  the owner changed the agent key expiry
 *       paid                    only at or above THRESHOLDS.largePaymentUsdc
 *   - USDC transfer events to the x402 payTo account at or above the same threshold
 *   - the XLM balance of each x402 fee payer, against THRESHOLDS.feePayerMinXlm
 *
 * The alert channel is a GitHub issue with the fixed label `stellar-alert`, opened through
 * the REST API with the workflow's own token. A run that opened one also exits 1, so the
 * failed-run email goes out as the second channel.
 *
 * Nothing is alerted twice and nothing is missed between runs:
 *   - every alert has an id (the RPC event id for an event) written into the issue body as
 *     `<!-- stellar-alert-id: ... -->`, and an alert whose id already has an issue is
 *     skipped. A low fee payer is one issue per account for as long as that issue is open.
 *   - a cursor file (kept in the Actions cache) holds the last ledger read per network. A
 *     run starts a few ledgers BEFORE it, which is free because of the ids. Without a
 *     cursor a run looks back THRESHOLDS.eventLookbackLedgers for vault events and
 *     THRESHOLDS.transferLookbackLedgers for transfers to payTo. A cursor is advanced only
 *     after every alert found on that network has its issue.
 *   - RPC keeps events for about 7 days. If the cursor is older than the oldest ledger the
 *     RPC still has, events were lost unread, and that gap is itself raised as an alert.
 *
 * Honest status: without GITHUB_TOKEN and GITHUB_REPOSITORY, or with --dry-run, nothing is
 * opened; each alert is printed as PREPARED and the cursor does not move.
 *
 *   node mcp/scripts/stellar-event-alerts.mjs --dry-run
 *   node mcp/scripts/stellar-event-alerts.mjs --cursor-file .stellar-alerts/cursor.json
 *   node mcp/scripts/stellar-event-alerts.mjs --test-alert     # one labeled TEST alert, end to end
 *
 * Exit codes: 0 nothing new, 1 at least one alert was raised (or prepared), 2 a read or an
 * issue call failed, so this run proves nothing about what it could not reach.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { Address, scValToNative, xdr } from '@stellar/stellar-sdk'

import { addressUrl, txUrl } from '../dist/chains/index.js'
import { sorobanServer } from '../dist/chains/stellar/client.js'
import { STELLAR_CHAINS, THRESHOLDS, human, jsonSafe, publishedVaults, railAccounts, xlmBalance } from './stellar-ops-lib.mjs'

const has = (name) => process.argv.includes(`--${name}`)
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? fallback : process.argv[i + 1]
}

const LABEL = 'stellar-alert'
const TEST_LABEL = 'test'
const DOCS = 'https://a-identity.mintlify.site/chains/stellar-operations'
const RUNBOOKS = 'https://a-identity.mintlify.site/chains/stellar-runbooks'
const MAX_NEW_ISSUES = 20
/** A status endpoint that cannot be read is a warning for this many runs in a row, then red. */
const MAX_STATUS_MISSES = 4

const DRY = has('dry-run')
const TEST = has('test-alert')
const CURSOR_FILE = arg('cursor-file', null)
const LOOKBACK = Number(arg('lookback-ledgers', THRESHOLDS.eventLookbackLedgers))
const TOKEN = process.env.GITHUB_TOKEN
const REPO = process.env.GITHUB_REPOSITORY
const API = (process.env.GITHUB_API_URL ?? 'https://api.github.com').replace(/\/+$/, '')
const CAN_OPEN = !DRY && Boolean(TOKEN) && Boolean(REPO)

const VAULT_RULES = {
  frozen_set: { call: 'set_frozen', what: 'The owner froze or unfroze the vault.' },
  withdrawn: { call: 'withdraw', what: 'The owner withdrew from the vault.' },
  policy_updated: { call: 'set_policy', what: 'The owner changed the spend policy.' },
  operator_set: { call: 'set_operator', what: 'The owner replaced the operator (agent) key.' },
  session_key_expiry_set: { call: 'set_session_key_expiry', what: 'The owner changed the agent key expiry.' },
}

let state = {}
if (CURSOR_FILE) {
  try {
    state = JSON.parse(readFileSync(CURSOR_FILE, 'utf8'))
  } catch {
    state = {}
  }
}

const alerts = []
let readFailed = false
const native = (v) => {
  try {
    return scValToNative(v)
  } catch {
    return null
  }
}
const amountOf = (v) => {
  if (typeof v === 'bigint') return v
  if (v && typeof v === 'object' && typeof v.amount === 'bigint') return v.amount
  if (Array.isArray(v) && typeof v[0] === 'bigint') return v[0]
  return null
}

/**
 * Every event matching `filters` from `start` to `end`, read in windows.
 *
 * A public RPC refuses one request that scans too many ledgers of a busy contract (pubnet
 * answered -32001 "request exceeded processing limit threshold" for six days of USDC
 * transfers on 2026-12-24), so the range is cut into windows and a refused window is
 * halved and tried again. A window that is still refused at 100 ledgers throws, which the
 * caller reports as an unread network. Deduplicated by event id, because a page that
 * follows a cursor can run past its window.
 */
async function allEvents(server, start, end, filters) {
  const out = new Map()
  let from = start
  let size = 1250
  while (from <= end) {
    const to = Math.min(from + size, end + 1)
    try {
      let req = { startLedger: from, endLedger: to, filters, limit: 200 }
      for (let page = 0; page < 50; page += 1) {
        const res = await server.getEvents(req)
        for (const e of res.events) out.set(e.id, e)
        if (res.events.length < 200 || !res.cursor) break
        req = { cursor: res.cursor, filters, limit: 200 }
      }
      from = to
    } catch (e) {
      const limited = /processing limit/i.test(e instanceof Error ? e.message : jsonSafe(e))
      if (!limited || size <= 100) throw e
      size = Math.floor(size / 2)
    }
  }
  return [...out.values()]
}

// The rail accounts, read once from the live backend. A miss is a warning, counted in the
// cursor file, and red only after MAX_STATUS_MISSES runs in a row: one slow answer from a
// status endpoint must not send the same failure mail every half hour.
let rail = null
try {
  rail = await railAccounts()
  state.statusMisses = 0
} catch (e) {
  state.statusMisses = (state.statusMisses ?? 0) + 1
  console.log(`::warning::The x402 Stellar status endpoint could not be read (${e instanceof Error ? e.message : e}); miss ${state.statusMisses} in a row. Fee payer balances and transfers to payTo are NOT checked in this run.`)
  if (state.statusMisses >= MAX_STATUS_MISSES) readFailed = true
}

const advanced = {}
for (const chain of STELLAR_CHAINS) {
  const net = chain.caip2
  const token = chain.settlementTokens?.[0]
  const largeUsdc = THRESHOLDS.largePaymentUsdc[net]
  const largeRaw = token && typeof largeUsdc === 'number' ? BigInt(Math.round(largeUsdc * 10 ** token.decimals)) : null
  const before = alerts.length
  try {
    const server = sorobanServer(chain)
    const health = await server.getHealth()
    const latest = health.latestLedger
    const oldest = health.oldestLedger ?? latest - LOOKBACK
    const cursor = state[net]?.ledger
    let start = typeof cursor === 'number' ? cursor - THRESHOLDS.eventOverlapLedgers : latest - LOOKBACK
    if (typeof cursor === 'number' && cursor < oldest) {
      alerts.push({
        id: `gap:${net}:${cursor}`,
        title: `[stellar-alert] ${net}: events between ledgers ${cursor} and ${oldest} were not read`,
        lines: [
          `The alert job last read ${net} up to ledger ${cursor}. The RPC now keeps events only from ledger ${oldest}, so anything a vault emitted in between was never checked.`,
          'Read the vault history on the explorer for that range and close this issue with what you found.',
        ],
      })
    }
    start = Math.max(start, oldest + 1)
    const vaults = publishedVaults(chain)
    console.log(`${net}: ledgers ${start} to ${latest} (${typeof cursor === 'number' ? `cursor ${cursor}` : 'no cursor, looking back'}), ${vaults.length} vault(s)`)

    // Vault events. No topic filter: a vault emits few events and the rules below read the
    // first topic, so a new event kind shows up in the count line instead of being dropped.
    const filters = []
    for (let i = 0; i < vaults.length; i += 5) filters.push({ type: 'contract', contractIds: vaults.slice(i, i + 5).map((v) => v.id) })
    let seen = 0
    for (let i = 0; i < filters.length; i += 5) {
      for (const e of await allEvents(server, start, latest, filters.slice(i, i + 5))) {
        seen += 1
        const contract = String(e.contractId ?? '')
        const vault = vaults.find((v) => v.id === contract)
        const kind = String(native(e.topic?.[0]) ?? '')
        const data = native(e.value)
        const rule = VAULT_RULES[kind]
        const common = [
          `Network: ${net}`,
          `Vault: ${vault?.label ?? 'published vault'} [${contract}](${addressUrl(chain, contract) ?? ''})`,
          `Transaction: [${e.txHash}](${txUrl(chain, e.txHash) ?? ''})`,
          `Ledger: ${e.ledger}, closed ${e.ledgerClosedAt ?? '(time not reported)'}`,
          `Event: \`${kind}\`, data \`${jsonSafe(data)}\``,
        ]
        if (rule) {
          alerts.push({ id: `event:${net}:${e.id}`, title: `[stellar-alert] ${rule.call} on the ${net} ${vault?.label ?? 'vault'} ${contract.slice(0, 8)}`, lines: [rule.what, ...common] })
        } else if (kind === 'paid') {
          const amount = amountOf(data)
          if (amount === null || (largeRaw !== null && amount >= largeRaw)) {
            const shown = amount === null ? 'an amount that could not be decoded' : `${human(amount, token.decimals)} ${token.symbol}`
            alerts.push({
              id: `event:${net}:${e.id}`,
              title: `[stellar-alert] large payment from the ${net} ${vault?.label ?? 'vault'} ${contract.slice(0, 8)}: ${shown}`,
              lines: [`The vault paid ${shown}, at or above the ${largeUsdc} ${token.symbol} alert threshold for ${net}.`, ...common],
            })
          }
        }
      }
    }
    console.log(`  vault events read: ${seen}`)

    // Transfers of the settlement token to the x402 payTo, large ones only.
    const payTo = rail?.get(net)?.payTo
    if (payTo && token && largeRaw !== null) {
      const topics = [[xdr.ScVal.scvSymbol('transfer').toXDR('base64'), '*', new Address(payTo).toScVal().toXDR('base64'), '*']]
      // With a cursor the scan starts where the last one ended. Without one it looks back a
      // day and not six: the token contract is the busiest on the network and the full
      // window is minutes of requests for a first run that has nothing to compare against.
      const from = typeof cursor === 'number' ? start : Math.max(start, latest - THRESHOLDS.transferLookbackLedgers)
      const transfers = await allEvents(server, from, latest, [{ type: 'contract', contractIds: [token.address], topics }])
      console.log(`  ${token.symbol} transfers to payTo ${payTo.slice(0, 8)} read: ${transfers.length}`)
      for (const e of transfers) {
        const amount = amountOf(native(e.value))
        if (amount !== null && amount < largeRaw) continue
        const shown = amount === null ? 'an amount that could not be decoded' : `${human(amount, token.decimals)} ${token.symbol}`
        alerts.push({
          id: `event:${net}:${e.id}`,
          title: `[stellar-alert] large payment to the ${net} x402 payTo: ${shown}`,
          lines: [
            `The x402 payTo account received ${shown}, at or above the ${largeUsdc} ${token.symbol} alert threshold for ${net}.`,
            `Network: ${net}`,
            `payTo: [${payTo}](${addressUrl(chain, payTo) ?? ''})`,
            `From: ${String(native(e.topic?.[1]) ?? '(not decoded)')}`,
            `Transaction: [${e.txHash}](${txUrl(chain, e.txHash) ?? ''})`,
            `Ledger: ${e.ledger}, closed ${e.ledgerClosedAt ?? '(time not reported)'}`,
          ],
        })
      }
    } else if (rail) {
      console.log(`  transfers to payTo not checked: ${payTo ? 'no settlement token' : 'the backend reports no payTo for this network'}`)
    }

    // Fee payer XLM.
    const feePayer = rail?.get(net)?.feePayer
    const minXlm = THRESHOLDS.feePayerMinXlm[net]
    if (feePayer && typeof minXlm === 'number') {
      const bal = await xlmBalance(chain, feePayer)
      const shown = bal.found ? `${bal.xlm} XLM` : 'no account on this network'
      console.log(`  fee payer ${feePayer.slice(0, 8)} (${rail.get(net).feePayerVar ?? 'variable not reported'}): ${shown}, threshold ${minXlm} XLM`)
      if (!bal.found || bal.xlm < minXlm) {
        alerts.push({
          id: `fee-payer-low:${net}:${feePayer}`,
          whileOpen: true,
          title: `[stellar-alert] ${net} x402 fee payer is low: ${shown}`,
          lines: [
            `The account that pays the network fee for every x402 sale on ${net} holds ${shown}, under the ${minXlm} XLM threshold. When it runs dry the rail stops broadcasting and every sale answers no_broadcaster or broadcast_failed.`,
            `Account: [${feePayer}](${addressUrl(chain, feePayer) ?? ''})`,
            `Top it up with a plain XLM payment from any account, then close this issue. Nothing reopens it; a new issue is opened if the balance is under the threshold again after this one is closed.`,
          ],
        })
      }
    } else if (rail) {
      console.log('  fee payer not checked: the backend reports no fee payer account for this network')
    }
    advanced[net] = { ledger: latest, at: new Date().toISOString(), first: before }
  } catch (e) {
    readFailed = true
    console.log(`::error::${net}: could not be read: ${e instanceof Error ? e.message : jsonSafe(e)}`)
  }
}

if (TEST) {
  const at = new Date().toISOString()
  alerts.push({
    id: `test:${process.env.GITHUB_RUN_ID ?? at}`,
    test: true,
    title: `[stellar-alert] TEST alert, not a real event (${at})`,
    lines: [
      'THIS IS A TEST. No vault event, payment or balance caused it.',
      'It was raised by running the Stellar alerts workflow by hand with test_alert set, to prove the whole path: the job runs, it opens an issue with the fixed label, and the run ends red so the failed-run email goes out.',
      `Run: ${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${REPO ?? '(local)'}/actions/runs/${process.env.GITHUB_RUN_ID ?? '(local)'}`,
      'Close this issue after reading it. It is the recorded test alert.',
    ],
  })
}

// ---- Issues ----
async function gh(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${TOKEN}`, accept: 'application/vnd.github+json', 'content-type': 'application/json', 'user-agent': 'stellar-alerts', 'x-github-api-version': '2022-11-28' },
    signal: AbortSignal.timeout(20000),
  })
  return res
}

let opened = 0
let prepared = 0
let skipped = 0
let issueFailed = false
const failedNets = new Set()
if (alerts.length) {
  let known = null
  if (CAN_OPEN) {
    try {
      known = new Map()
      for (let page = 1; page <= 10; page += 1) {
        const res = await gh(`/repos/${REPO}/issues?labels=${LABEL}&state=all&per_page=100&page=${page}`)
        if (!res.ok) throw new Error(`HTTP ${res.status} listing issues`)
        const list = await res.json()
        for (const it of list) {
          const m = /<!-- stellar-alert-id: (.+?) -->/.exec(it.body ?? '')
          if (m) known.set(m[1], known.get(m[1]) === 'open' ? 'open' : it.state)
        }
        if (list.length < 100) break
      }
      for (const [name, color, description] of [
        [LABEL, 'b60205', 'Raised by the Stellar alerts workflow'],
        [TEST_LABEL, 'cccccc', 'A test of an alert path, not a real event'],
      ]) {
        const res = await gh(`/repos/${REPO}/labels`, { method: 'POST', body: JSON.stringify({ name, color, description }) })
        if (!res.ok && res.status !== 422) throw new Error(`HTTP ${res.status} creating the label ${name}`)
      }
    } catch (e) {
      issueFailed = true
      known = null
      console.log(`::error::GitHub issues could not be read, so no alert was opened: ${e instanceof Error ? e.message : e}`)
    }
  }
  for (const a of alerts) {
    const net = /^(?:event|gap|fee-payer-low):([^:]+:[^:]+):/.exec(a.id)?.[1]
    const body = [...a.lines, '', `What is monitored and what to do: ${DOCS} and ${RUNBOOKS}`, '', `<!-- stellar-alert-id: ${a.id} -->`].join('\n')
    if (!CAN_OPEN || !known) {
      prepared += 1
      if (net) failedNets.add(net)
      console.log(`PREPARED (${DRY ? '--dry-run' : CAN_OPEN ? 'issues unreadable' : 'no GITHUB_TOKEN and GITHUB_REPOSITORY'}, nothing opened): ${a.title}`)
      console.log(body.split('\n').map((l) => `    ${l}`).join('\n'))
      continue
    }
    const state0 = known.get(a.id)
    if (state0 && (!a.whileOpen || state0 === 'open')) {
      skipped += 1
      continue
    }
    if (opened >= MAX_NEW_ISSUES) {
      issueFailed = true
      if (net) failedNets.add(net)
      console.log(`::error::More than ${MAX_NEW_ISSUES} new alerts in one run; the rest wait for the next run: ${a.title}`)
      continue
    }
    try {
      const res = await gh(`/repos/${REPO}/issues`, { method: 'POST', body: JSON.stringify({ title: a.title, body, labels: a.test ? [LABEL, TEST_LABEL] : [LABEL] }) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const made = await res.json()
      opened += 1
      known.set(a.id, 'open')
      console.log(`ALERT opened: ${a.title}\n    ${made.html_url}`)
    } catch (e) {
      issueFailed = true
      if (net) failedNets.add(net)
      console.log(`::error::Could not open the issue for "${a.title}": ${e instanceof Error ? e.message : e}`)
    }
  }
}

// The cursor moves only for a network that was read in full and whose alerts all have an issue.
if (CURSOR_FILE && CAN_OPEN) {
  for (const [net, c] of Object.entries(advanced)) if (!failedNets.has(net)) state[net] = { ledger: c.ledger, at: c.at }
  mkdirSync(dirname(CURSOR_FILE), { recursive: true })
  writeFileSync(CURSOR_FILE, `${JSON.stringify(state, null, 2)}\n`)
  console.log(`cursor written: ${Object.entries(state).filter(([, v]) => v && typeof v === 'object').map(([k, v]) => `${k}=${v.ledger}`).join(' ')}`)
} else {
  console.log(`cursor not written (${CURSOR_FILE ? 'nothing can be opened in this mode' : 'no --cursor-file'})`)
}

console.log(`\nalerts found ${alerts.length}: opened ${opened}, already had an issue ${skipped}, prepared only ${prepared}`)
if (readFailed || issueFailed) {
  console.log('RED: a read or an issue call failed. This run proves nothing about what it could not reach.')
  process.exit(2)
}
if (opened || prepared) {
  console.log(TEST && opened + prepared === 1 ? 'RED ON PURPOSE: the TEST alert was raised. The failed-run email is the second half of the test.' : 'RED ON PURPOSE: an alert was raised. Read the issue.')
  process.exit(1)
}
console.log('ok: nothing new.')
