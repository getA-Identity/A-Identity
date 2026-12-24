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
 * Then the money, with the page's own deposit builders (planDeposit, prepareDepositTx): the
 * owner has no USDC trustline yet, so the balance view says so and the plan refuses; the
 * owner opens a trustline and buys a little test USDC with test XLM on the testnet order
 * book; a deposit above what the owner holds is refused by the plan and by the token contract
 * in simulation; a deposit of 0.05 goes into the vault and the vault's balance is read back;
 * the owner withdraws it with the contract's withdraw and the balance is read back as 0.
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
import { Asset, Operation, rpc } from '@stellar/stellar-sdk'
import { formatUnits, planDeposit, prepareDepositTx, readTokenBalance, stroopsToXlm } from '../src/lib/stellar/vault-tx.ts'

const FRIENDBOT = 'https://friendbot.stellar.org/?addr='
/** Test USDC the owner buys with test XLM, and how much of it goes into the vault. */
const BUY = '0.2'
const DEPOSIT = '0.05'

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

/** Sign and send an envelope a page function already prepared (the deposit), and record it like `run` does. */
async function sendPrepared(name, prepared) {
  const result = await submitVaultTx({ rpcUrls, prepared, signedXdr: sign(prepared.xdr, prepared.networkPassphrase), waitMs: 90_000 })
  const step = { step: name, outcome: result.outcome, hash: result.hash, ledger: result.ledger ?? null, feeXlm: prepared.feeXlm, rpc: prepared.rpcUrl, explorer: `https://stellar.expert/explorer/testnet/tx/${result.hash}` }
  out.steps.push(step)
  if (result.outcome !== 'settled') throw new Error(`${name} did not make a ledger in time (hash ${result.hash})`)
  return step
}

/**
 * A classic (non-contract) transaction from the throwaway owner: the trustline and the test
 * USDC purchase. It is not something the page builds; it only gives the owner test money so
 * the page's deposit has something to send.
 */
async function classic(name, operations) {
  const server = new rpc.Server(rpcUrls[0])
  const account = await server.getAccount(owner.publicKey())
  let builder = new TransactionBuilder(account, { fee: '1000', networkPassphrase: build.networkPassphrase })
  for (const op of operations) builder = builder.addOperation(op)
  const tx = builder.setTimeout(120).build()
  tx.sign(owner)
  const sent = await server.sendTransaction(tx)
  if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') throw new Error(`${name} was not accepted by the network (${sent.status}${sent.errorResult ? `, ${sent.errorResult.result.type}` : ''})`)
  let got = { status: 'NOT_FOUND' }
  for (let i = 0; i < 60 && got.status === 'NOT_FOUND'; i++) {
    await new Promise((r) => setTimeout(r, 1500))
    got = await server.getTransaction(sent.hash)
  }
  const step = { step: name, outcome: got.status === 'SUCCESS' ? 'settled' : got.status === 'FAILED' ? 'failed' : 'pending', hash: sent.hash, ledger: got.ledger ?? null, feeXlm: stroopsToXlm(tx.fee), rpc: rpcUrls[0], explorer: `https://stellar.expert/explorer/testnet/tx/${sent.hash}` }
  out.steps.push(step)
  if (got.status !== 'SUCCESS') throw new Error(`${name} did not succeed on the ledger (hash ${sent.hash}, status ${got.status})`)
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

  // The money, through the page's own deposit functions. The classic asset behind the USDC
  // contract is read from the contract itself (its name is CODE:ISSUER), never typed here.
  const token = build.token
  const tokenName = String(await readVaultView({ rpcUrls, networkPassphrase: build.networkPassphrase, contract: token.address, method: 'name' }))
  const [assetCode, assetIssuer] = tokenName.split(':')
  if (assetCode !== token.symbol || !assetIssuer) throw new Error(`the token contract names itself ${tokenName}, which is not a classic ${token.symbol} asset`)
  const asset = new Asset(assetCode, assetIssuer)
  const balanceOf = (account) => readTokenBalance({ rpcUrls, networkPassphrase: build.networkPassphrase, token: token.address, account })
  const show = (b) => (b.state === 'read' ? formatUnits(b.raw, token.decimals) : b.state)
  const planFor = (amount, balance) => planDeposit({ build, vault: contract, depositor: owner.publicKey(), owner: owner.publicKey(), amount, walletNetwork: build.caip2, balance })
  const vaultBalance = async () => formatUnits(BigInt(await view('balance')), token.decimals)
  const money = { token: token.address, asset: tokenName, bought: BUY, deposit: DEPOSIT }
  out.money = money

  // No trustline yet: the balance view answers that, and the plan refuses before anything is built.
  const before = await balanceOf(owner.publicKey())
  money.ownerBalanceBeforeTrustline = show(before)
  const early = planFor(DEPOSIT, before)
  money.depositBeforeTrustline = early.ok ? 'UNEXPECTED: the plan accepted it' : { refusedByPlan: true, code: early.code, reason: early.reason, signed: false }

  await classic('trustline + buy test USDC on the testnet order book', [
    Operation.changeTrust({ asset }),
    Operation.pathPaymentStrictReceive({ sendAsset: Asset.native(), sendMax: '50', destination: owner.publicKey(), destAsset: asset, destAmount: BUY }),
  ])
  const funded = await balanceOf(owner.publicKey())
  money.ownerBalanceAfterBuy = show(funded)

  // More than the owner holds: the plan refuses it, and so does the token contract when the
  // same transfer is simulated with the plan's balance check stepped around.
  const tooMuch = planFor('1000', funded)
  const forced = planFor('1000', { state: 'read', raw: 10n ** 18n })
  money.depositAboveBalance = { plan: tooMuch.ok ? 'UNEXPECTED: the plan accepted it' : { refusedByPlan: true, code: tooMuch.code, reason: tooMuch.reason, signed: false } }
  if (forced.ok) {
    try {
      await prepareDepositTx({ rpcUrls, plan: forced.plan })
      money.depositAboveBalance.token = 'UNEXPECTED: the simulation accepted it'
    } catch (e) {
      money.depositAboveBalance.token = e instanceof DirectTxError ? { refusedInSimulation: true, code: e.code, errorName: e.errorName ?? null, errorCode: e.errorCode ?? null, reason: e.message, signed: false } : String(e)
    }
  }

  // The deposit: planned, simulated and assembled by the same functions the page calls.
  const planned2 = planFor(DEPOSIT, funded)
  if (!planned2.ok) throw new Error(`deposit refused before building: ${planned2.reason}`)
  money.depositArgs = { from: planned2.plan.depositor, to: planned2.plan.vault, amountBaseUnits: planned2.plan.amountRaw.toString() }
  await sendPrepared(`deposit ${DEPOSIT} ${token.symbol} (token transfer into the vault)`, await prepareDepositTx({ rpcUrls, plan: planned2.plan }))
  money.vaultBalanceAfterDeposit = await vaultBalance()
  money.vaultTokenBalanceAfterDeposit = show(await balanceOf(contract))
  money.ownerBalanceAfterDeposit = show(await balanceOf(owner.publicKey()))

  // The owner takes it back out with the contract's own withdraw, and the vault reads 0.
  await run(`withdraw ${DEPOSIT} ${token.symbol} (owner call)`, call({ method: 'withdraw', to: owner.publicKey(), amountRaw: planned2.plan.amountRaw }))
  money.vaultBalanceAfterWithdraw = await vaultBalance()
  money.ownerBalanceAfterWithdraw = show(await balanceOf(owner.publicKey()))
  money.balancesMatch =
    money.vaultBalanceAfterDeposit === DEPOSIT &&
    money.vaultTokenBalanceAfterDeposit === DEPOSIT &&
    money.vaultBalanceAfterWithdraw === '0' &&
    money.ownerBalanceAfterWithdraw === money.ownerBalanceAfterBuy
  if (!money.balancesMatch) throw new Error('the balances read back do not match the deposit and the withdrawal')
  out.ok = true
} catch (e) {
  out.ok = false
  out.error = e instanceof Error ? e.message : String(e)
}
out.finishedAt = new Date().toISOString()
console.log(JSON.stringify(out, null, 2))
process.exit(out.ok ? 0 : 1)
