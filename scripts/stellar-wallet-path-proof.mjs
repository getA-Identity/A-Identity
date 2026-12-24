/**
 * Prove the console's wallet-path builders on Stellar TESTNET, with no browser and no backend.
 *
 *   node scripts/stellar-wallet-path-proof.mjs
 *
 * It imports the SAME functions /app/vault/stellar uses (src/lib/stellar/vault-tx.ts) and the
 * same generated build table, creates a throwaway account with Friendbot, and then, with that
 * account as owner, source and fee payer: creates a vault from the network's current build,
 * allows one payee, turns the allowlist on, freezes, unfreezes, and asks for a withdrawal the
 * empty vault must refuse. Every step goes straight to a public Soroban RPC from the registry
 * list. The throwaway key lives in this process only and is never printed or written.
 *
 * Testnet only, by construction: the script picks the build whose realMoney is false and
 * stops if it cannot find one. It never touches pubnet.
 */
import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk'
import { CHAIN_RPC_URLS } from '../src/lib/chains.ts'
import { STELLAR_VAULT_BUILDS } from '../src/lib/stellar/vault-builds.generated.ts'
import {
  DirectTxError,
  buildDeployTx,
  buildOwnerCallTx,
  planDeploy,
  prepareVaultTx,
  randomSalt,
  readVaultOwner,
  readVaultView,
  submitVaultTx,
  wasmIsLive,
} from '../src/lib/stellar/vault-tx.ts'

const FRIENDBOT = 'https://friendbot.stellar.org/?addr='

const build = STELLAR_VAULT_BUILDS.find((b) => b.caip2 === 'stellar:testnet')
if (!build || build.realMoney) {
  console.error('No testnet build in the generated table. Nothing was sent.')
  process.exit(1)
}
const rpcUrls = CHAIN_RPC_URLS[build.chainId]
const out = { network: build.caip2, startedAt: new Date().toISOString(), wasmHash: build.newVaultWasmHash, version: build.newVaultVersion, steps: [] }

const code = await wasmIsLive({ rpcUrls, wasmHash: build.newVaultWasmHash })
out.wasm = code
if (!code.live) {
  console.error(JSON.stringify({ ...out, stopped: 'the current vault build is not live on testnet, so nothing was deployed' }, null, 2))
  process.exit(1)
}

const owner = Keypair.random()
const operator = Keypair.random().publicKey()
const payee = Keypair.random().publicKey()
const funded = await fetch(`${FRIENDBOT}${owner.publicKey()}`)
if (!funded.ok) {
  console.error(`Friendbot answered HTTP ${funded.status}. Nothing was deployed.`)
  process.exit(1)
}
out.owner = owner.publicKey()
out.operator = operator
out.payee = payee

const sign = (xdr, passphrase) => {
  const tx = TransactionBuilder.fromXDR(xdr, passphrase)
  tx.sign(owner)
  return tx.toXDR()
}

async function run(name, buildTx) {
  const prepared = await prepareVaultTx({ rpcUrls, networkPassphrase: build.networkPassphrase, source: owner.publicKey(), build: buildTx })
  const result = await submitVaultTx({ rpcUrls, prepared, signedXdr: sign(prepared.xdr, prepared.networkPassphrase), waitMs: 90_000 })
  const step = { step: name, outcome: result.outcome, hash: result.hash, ledger: result.ledger ?? null, feeXlm: prepared.feeXlm, rpc: prepared.rpcUrl, explorer: `https://stellar.expert/explorer/testnet/tx/${result.hash}` }
  out.steps.push(step)
  if (result.outcome !== 'settled') throw new Error(`${name} did not make a ledger in time (hash ${result.hash})`)
  return step
}

try {
  const planned = planDeploy({ build, owner: owner.publicKey(), operator, dailyCap: '1', perPayment: '0.25' })
  if (!planned.ok) throw new Error(`deploy refused before building: ${planned.reason}`)
  const salt = randomSalt()
  let contract = ''
  await run('deploy', (source) => {
    const built = buildDeployTx(planned.plan, source, salt)
    contract = built.contractId
    return built.tx
  })
  out.contract = contract
  const view = (method, args) => readVaultView({ rpcUrls, networkPassphrase: build.networkPassphrase, contract, method, args })
  const call = (c) => (source) => buildOwnerCallTx({ networkPassphrase: build.networkPassphrase, contract, source, call: c })

  out.ownerReadBack = await readVaultOwner({ rpcUrls, networkPassphrase: build.networkPassphrase, contract })
  out.ownerMatches = out.ownerReadBack === owner.publicKey()
  out.policyReadBack = { dailyCap: String(await view('daily_cap')), autoApproveMax: String(await view('auto_approve_max')), token: String(await view('token')) }

  await run('set_allowed', call({ method: 'set_allowed', payee, allowed: true }))
  await run('set_policy (allowlist on)', call({ method: 'set_policy', dailyCapRaw: planned.plan.dailyCapRaw, perPaymentRaw: planned.plan.perPaymentRaw, allowlistEnabled: true }))
  out.allowlistEnabled = await view('allowlist_enabled')

  await run('freeze', call({ method: 'set_frozen', frozen: true }))
  out.frozenAfterFreeze = await view('frozen')
  await run('unfreeze', call({ method: 'set_frozen', frozen: false }))
  out.frozenAfterUnfreeze = await view('frozen')

  // The vault holds nothing, so a withdrawal must be refused in simulation, with the
  // contract's typed error, before any signature is asked for.
  try {
    await prepareVaultTx({ rpcUrls, networkPassphrase: build.networkPassphrase, source: owner.publicKey(), build: call({ method: 'withdraw', to: owner.publicKey(), amountRaw: 1n }) })
    out.withdrawFromEmptyVault = 'UNEXPECTED: the simulation accepted it'
  } catch (e) {
    out.withdrawFromEmptyVault = e instanceof DirectTxError ? { refusedInSimulation: true, code: e.code, errorName: e.errorName ?? null, errorCode: e.errorCode ?? null, signed: false } : String(e)
  }
  out.ok = true
} catch (e) {
  out.ok = false
  out.error = e instanceof Error ? e.message : String(e)
}
out.finishedAt = new Date().toISOString()
console.log(JSON.stringify(out, null, 2))
process.exit(out.ok ? 0 : 1)
