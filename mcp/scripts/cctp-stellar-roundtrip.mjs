#!/usr/bin/env node
/**
 * Drive one CCTP leg between an EVM chain and Stellar from an operator machine, through
 * the same module the backend serves (mcp/src/cctp-stellar.ts).
 *
 *   node --env-file=.env scripts/cctp-stellar-roundtrip.mjs --from arc --to stellar-testnet --amount 0.2 [--recipient G...] [--execute] [--resume <burn tx>]
 *   node --env-file=.env scripts/cctp-stellar-roundtrip.mjs --from stellar-testnet --to arc --amount 0.15 --execute
 *
 * Without --execute nothing is signed or broadcast: every step is printed prepared, or, with
 * --resume, that burn is looked up once at Iris and the mint is printed prepared, carrying the
 * attested message once Iris has it. Such a run always carries a reason, so it exits 1; the
 * exit code is 0 only for a leg that ran to its end with nothing left to report. With
 * --execute a mainnet pair is refused unless CCTP_STELLAR_ALLOW_MAINNET=true is in the
 * environment, and the module caps the amount either way. Keys: CCTP_STELLAR_TESTNET_SECRET /
 * CCTP_STELLAR_PUBNET_SECRET for the Stellar side, CCTP_EVM_SIGNER_KEY for the EVM side. A
 * chain's own signer is never used to bridge, so set CCTP_EVM_SIGNER_KEY in the operator's
 * environment for this run.
 */
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def
}
const from = arg('from', '')
const to = arg('to', '')
const amountUsd = Number(arg('amount', '0'))
const recipient = arg('recipient', undefined)
const resumeBurnTx = arg('resume', undefined)
const execute = process.argv.includes('--execute')
if (!from || !to || !amountUsd) {
  console.error('usage: --from <chain> --to <chain> --amount <usd> [--recipient <addr>] [--execute] [--resume <burn tx>]')
  process.exit(1)
}
let bridgeCctp
try {
  ;({ bridgeCctp } = await import('../dist/cctp-stellar.js'))
} catch {
  console.error('error: mcp/dist not built. Run: cd mcp && npm run build')
  process.exit(1)
}
const started = Date.now()
const r = await bridgeCctp({ from, to, amountUsd, recipient, execute, resumeBurnTx, finality: 2000 })
console.log(JSON.stringify(r, null, 2))
console.log(`elapsed ${Math.round((Date.now() - started) / 1000)} s`)
process.exit('error' in r || r.reason ? 1 : 0)
