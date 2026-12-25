import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { CHAINS } from '../chains/registry.js'
import { networkPassphrase } from '../chains/stellar/client.js'
import { FRONTEND_VAULT_BUILDS_MODULE, RETIRED_FOR_NEW_VAULTS, frontendVaultBuilds, newVaultBuildOf, renderFrontendVaultBuilds } from '../stellar/stellar-vault.js'

/**
 * The Stellar console's pure helpers, run from src/ as they ship.
 *
 * src/ has no test runner of its own, and what a helper RETURNS is not something a source
 * search can pin. So the module is imported straight from the repository through Node's
 * TypeScript type stripping (unflagged since Node 22.18; CI runs 22), which works for a file
 * whose only imports are type imports, like src/lib/stellar/kit.ts. Kept to such files on
 * purpose: a module that needs the bundler's path resolution cannot be loaded this way.
 */

/** Compiled to dist/, so the repository root is two levels up. */
const repoUrl = (rel: string) => new URL(`../../../${rel}`, import.meta.url)
const repo = (rel: string) => readFileSync(fileURLToPath(repoUrl(rel)), 'utf8')

type KitModule = {
  stellarWalletPresence: (w: { id: string; isAvailable: boolean }) => 'installed' | 'web' | 'missing'
  WEB_WALLET_IDS: ReadonlySet<string>
}
const loadKit = async () => (await import(repoUrl('src/lib/stellar/kit.ts').href)) as KitModule

test('a Stellar web wallet is never reported as found in this browser', async () => {
  const { stellarWalletPresence, WEB_WALLET_IDS } = await loadKit()
  // The kit reports Albedo and xBull as available in every browser, because each opens its
  // own site. "Available" therefore says nothing about what is installed here.
  for (const id of ['albedo', 'xbull']) {
    assert.ok(WEB_WALLET_IDS.has(id), `${id} is no longer listed as a web wallet`)
    assert.equal(stellarWalletPresence({ id, isAvailable: true }), 'web')
    assert.equal(stellarWalletPresence({ id, isAvailable: false }), 'web')
  }
  assert.equal(stellarWalletPresence({ id: 'freighter', isAvailable: true }), 'installed')
  assert.equal(stellarWalletPresence({ id: 'freighter', isAvailable: false }), 'missing')
  assert.equal(stellarWalletPresence({ id: 'lobstr', isAvailable: false }), 'missing')
})

test('the wallet picker labels a Stellar wallet by its presence, not by isAvailable', () => {
  // What shipped before: `status: w.isAvailable ? 'detected' : 'missing'`, which told a
  // person with no extension at all that Albedo and xBull were "Detected in this browser".
  const modal = repo('src/components/auth/WalletModal.tsx')
  assert.match(modal, /stellarWalletPresence\(w\)/, 'WalletModal no longer derives a Stellar row from stellarWalletPresence')
  assert.doesNotMatch(modal, /isAvailable\s*\?\s*'detected'/, 'WalletModal labels a Stellar wallet detected from isAvailable alone again')
  assert.match(modal, /Web wallet, opens its own site/, 'a web wallet row lost its own label')
})

test('a vault restored in this browser shows the owner it read, not a warning that it could not read one', () => {
  // What shipped before: the restore path stored read: 'restored in this browser; ...', and the
  // card shows the owner only when read is 'live', so a vault whose owner() had just been read
  // live, and matched, was captioned "could not be read back just now". Seen on testnet on
  // 2026-12-10, on the same page that then settled the owner's set_policy.
  const page = repo('src/routes/Stellar.tsx')
  const restore = page.slice(page.indexOf('rememberedVault(net, account.contractId)'), page.indexOf('setRestoredAllowlistOn(v.allowlistEnabled)'))
  assert.ok(restore.length > 0, 'the restore path moved; find it again')
  assert.match(restore, /readPasskeyVault\(net, remembered\)/, 'the restore no longer reads the vault live')
  assert.match(restore, /v\.owner !== account\.contractId\) return/, 'the restore keeps a vault without checking its live owner')
  assert.match(restore, /ownerReadBack: \{ owner: v\.owner, matches: true, read: 'live' \}/, 'a restored vault is not marked as read live')
  assert.match(page, /vault\.ownerReadBack\.read === 'live' \?/, 'the card no longer decides on read === live')
})

test('the page says "the vault refused it" only for the vault: a call the backend declined to sign, or the network turned away, is shown with its reason', () => {
  // Steps 5 and 6 word an agent payment of outcome 'refused' as the vault saying no (a red
  // refused chip, "The vault refused it"). The backend answers `refused` for two more
  // speakers, marked refusedBy: 'server' and rejection, and the vault is neither of them.
  const api = repo('src/lib/stellar/passkey-api.ts')
  const pay = api.slice(api.indexOf('export async function agentPay('))
  assert.ok(pay.startsWith('export async function agentPay('), 'agentPay moved; find it again')
  assert.match(
    pay,
    /if \(body\.outcome === 'refused' && body\.refusedBy !== 'server' && !body\.rejection\) \{\s+return \{\s+outcome: 'refused',/,
    'the refused arm no longer leaves out a call the backend declined to sign or the network turned away',
  )
  assert.doesNotMatch(pay, /if \(body\.outcome === 'refused'\) \{/, 'every refused answer is worded as the vault refusing again')
  // What that arm leaves out takes the one below it, which carries the backend's own reason,
  // and both cards print that reason as it came.
  assert.match(pay, /reason: body\.reason \?\? body\.note \?\? explainError\(res\.status, body\.error\)/)
  const page = repo('src/routes/Stellar.tsx')
  assert.match(page, /refusal && refusal\.outcome !== 'refused' && refusal\.outcome !== 'settled' && <p className="text-xs text-warn">\{refusal\.reason\}<\/p>/)
  assert.match(page, /payment && payment\.outcome !== 'settled' && payment\.outcome !== 'refused' && <p className="text-xs text-warn">\{payment\.reason\}<\/p>/)
})

test('step 5 is drawn as finished only for the vault\'s own refusal: a payment the backend declined to sign, or the network turned away, leaves the step open', () => {
  // A source-text test, like the ones above: the page cannot be loaded here. It lifts the one
  // line that decides step 5's status out of the page and evaluates that expression as it
  // ships, for every outcome an agent payment can come back with.
  const api = repo('src/lib/stellar/passkey-api.ts')
  const type = api.slice(api.indexOf('export type AgentPay ='), api.indexOf('type PayBody ='))
  const outcomes = [...type.matchAll(/outcome: ([^;]+);/g)].flatMap((m) => [...m[1].matchAll(/'([a-z]+)'/g)].map((n) => n[1])).sort()
  assert.deepEqual(outcomes, ['failed', 'pending', 'prepared', 'refused', 'settled'], 'AgentPay gained or lost an outcome; decide how step 5 draws it')

  const page = repo('src/routes/Stellar.tsx')
  const decl = 'const refusedStatus: Status = '
  const line = page.split('\n').find((l) => l.trim().startsWith(decl))
  assert.ok(line, 'the line that decides the status of step 5 moved; find it again')
  const statusFor = new Function('vault', 'allowlistOn', 'refusal', 'busy', `return ${line.trim().slice(decl.length)}`) as (
    vault: object | null,
    allowlistOn: boolean,
    refusal: { outcome: string } | null,
    busy: string | null,
  ) => string
  const vault = { contract: 'a vault' }

  for (const outcome of outcomes) {
    const drawn = statusFor(vault, true, { outcome }, null)
    assert.notEqual(drawn, 'done', `${outcome}: step 5 has no answer it draws with the finished border`)
    // The refusal the step is there to show keeps its own look. Everything else, a failed
    // answer first of all, leaves the step open: the reason is printed under the button.
    assert.equal(drawn, outcome === 'refused' ? 'stopped' : 'ready', outcome)
    // While the next attempt is in flight, an answer that was not the vault's refusal shows as busy.
    assert.equal(statusFor(vault, true, { outcome }, 'refused'), outcome === 'refused' ? 'stopped' : 'busy', outcome)
  }
  assert.equal(statusFor(vault, true, null, null), 'ready')
  assert.equal(statusFor(vault, true, null, 'refused'), 'busy')
  // Locked until there is a vault with its allowlist on, whatever an earlier answer said.
  assert.equal(statusFor(null, true, { outcome: 'refused' }, null), 'locked')
  assert.equal(statusFor(vault, false, { outcome: 'failed' }, null), 'locked')

  // What those statuses look like, and whose the refused chip is: the card and the chip as written.
  assert.match(page, /status === 'done' \? 'border-ok\/35' : status === 'stopped' \? 'border-warn\/35' : status === 'locked' \? 'border-border' : 'border-accent\/35'/)
  assert.match(page, /status=\{refusedStatus\}\s+chip=\{refusal\?\.outcome === 'refused' \? <Chip tone="danger">refused<\/Chip> : undefined\}/)
})

// ── the owner's wallet path on mainnet (SOW 3, D3 item 4) ─────────────────────────

test('the generated vault build table is in sync with the registry', () => {
  assert.equal(
    repo(FRONTEND_VAULT_BUILDS_MODULE),
    renderFrontendVaultBuilds(CHAINS, networkPassphrase),
    'src/lib/stellar/vault-builds.generated.ts is stale: run cd mcp && npm run gen:chains',
  )
})

test('a new vault is created from the newest published build, and never from the first version', () => {
  const builds = frontendVaultBuilds(CHAINS, networkPassphrase)
  assert.deepEqual(builds.map((b) => b.caip2).sort(), ['stellar:pubnet', 'stellar:testnet'])
  for (const b of builds) {
    const chain = CHAINS.find((c) => c.caip2 === b.caip2)
    assert.ok(chain)
    assert.equal(b.realMoney, !chain.testnet)
    assert.equal(b.networkPassphrase, networkPassphrase(chain))
    // The token a new vault holds is the chain's own USDC settlement token, unmodified.
    const usdc = (chain.settlementTokens ?? []).find((t) => t.symbol === 'USDC')
    assert.deepEqual(b.token, usdc ? { symbol: 'USDC', address: usdc.address, decimals: usdc.decimals } : null)
    // Real money carries the coded limits; a test network carries none.
    assert.deepEqual(b.newVaultLimits, chain.testnet ? null : { dailyCap: '1', perPayment: '0.25' })
    const published = chain.contracts.knownVaultWasmHashes ?? []
    const newest = published[published.length - 1]
    if (b.newVaultWasmHash) {
      assert.equal(b.newVaultWasmHash, newest.hash.toLowerCase())
      assert.equal(b.newVaultVersion, newest.version)
      assert.ok(!RETIRED_FOR_NEW_VAULTS.includes(newest.version), `${b.caip2} offers a retired build for new vaults`)
      assert.equal(b.newVaultClosedReason, null)
    } else {
      assert.ok(b.newVaultClosedReason, `${b.caip2} offers no new vault and does not say why`)
    }
    for (const k of b.knownBuilds) assert.equal(k.retiredForNewVaults, RETIRED_FOR_NEW_VAULTS.includes(k.version))
  }
})

test('mainnet offers no new vault while its only published build is v0.1.0, and one appended registry entry opens it', () => {
  const pubnet = CHAINS.find((c) => c.caip2 === 'stellar:pubnet')
  assert.ok(pubnet)
  const today = newVaultBuildOf(pubnet)
  const published = pubnet.contracts.knownVaultWasmHashes ?? []
  if (published.every((k) => RETIRED_FOR_NEW_VAULTS.includes(k.version))) {
    assert.deepEqual(today, { hash: null, version: null, closedReason: 'New vaults on mainnet open when the current contract version is uploaded there.' })
  } else {
    // A current build has been recorded since this test was written: it must be the one offered.
    assert.equal(today.hash, published[published.length - 1].hash.toLowerCase())
  }
  // The one field: append the current build to contracts.knownVaultWasmHashes.
  const current = { hash: 'AB'.repeat(32), version: 'v0.1.2' }
  const opened = { ...pubnet, contracts: { ...pubnet.contracts, knownVaultWasmHashes: [...published.filter((k) => RETIRED_FOR_NEW_VAULTS.includes(k.version)), current] } }
  assert.deepEqual(newVaultBuildOf(opened), { hash: 'ab'.repeat(32), version: 'v0.1.2', closedReason: null })
  // spendVaultWasmHash alone does not open it: that field carries no version label to check.
  const unlabeled = { ...pubnet, contracts: { ...pubnet.contracts, spendVaultWasmHash: 'cd'.repeat(32), knownVaultWasmHashes: published.filter((k) => RETIRED_FOR_NEW_VAULTS.includes(k.version)) } }
  assert.equal(newVaultBuildOf(unlabeled).hash, null)
  // Something that is not a wasm hash is never offered, and neither is a chain with no list.
  assert.equal(newVaultBuildOf({ ...pubnet, contracts: { ...pubnet.contracts, knownVaultWasmHashes: [{ hash: 'nope', version: 'v0.1.2' }] } }).hash, null)
  assert.equal(newVaultBuildOf({ ...pubnet, contracts: { ...pubnet.contracts, knownVaultWasmHashes: [] } }).hash, null)
})

test('the browser builders retire the same versions the registry projection does, and the deploy never asks our backend', () => {
  const tx = repo('src/lib/stellar/vault-tx.ts')
  const m = /export const RETIRED_VAULT_VERSIONS: readonly string\[\] = (\[[^\]]*\])/.exec(tx)
  assert.ok(m, 'RETIRED_VAULT_VERSIONS moved; find it again')
  assert.deepEqual(JSON.parse(m[1].replace(/'/g, '"')), [...RETIRED_FOR_NEW_VAULTS])
  // The builders and the lookup they read are free of our API client: a deploy works with
  // the backend unreachable because nothing in its path can call it.
  for (const file of ['src/lib/stellar/vault-tx.ts', 'src/lib/stellar/vault-direct.ts', 'src/lib/stellar/mainnet-ack.ts']) {
    const text = repo(file)
    assert.doesNotMatch(text, /apiFetch|from '\.\.\/api'|\/api\//, `${file} reaches for the backend`)
  }
  const vault = repo('src/lib/stellar/vault.ts')
  const deploy = vault.slice(vault.indexOf('export async function prepareDeployVault('))
  assert.ok(deploy.startsWith('export async function prepareDeployVault('), 'prepareDeployVault moved; find it again')
  assert.doesNotMatch(deploy, /apiFetch/, 'the deploy path calls the backend')
  // The envelope the wallet signed must be the one that was shown, or it is not sent.
  assert.match(tx, /if \(hashHex !== prepared\.hash\)\s+throw new DirectTxError\('failed', 'The wallet signed a different transaction than the one shown, so it was not sent\.'\)/)
})

test('no mainnet signature without the ticked disclosure: the signing code checks it, and the four facts are all stated', () => {
  const vault = repo('src/lib/stellar/vault.ts')
  const preflight = vault.slice(vault.indexOf('async function walletPreflight('), vault.indexOf('/** A direct-RPC step that stopped'))
  assert.ok(preflight.startsWith('async function walletPreflight('), 'walletPreflight moved; find it again')
  assert.match(preflight, /if \(isRealMoney\(input\.network\) && !mainnetAcknowledged\(\)\)\s+throw new OwnerActionError\(\{\s+code: 'mainnet_ack_needed'/)
  assert.ok(preflight.indexOf("code: 'mainnet_ack_needed'") < preflight.lastIndexOf('return signer'), 'the acknowledgement is checked after the signer is returned')
  // Every path that asks the wallet for a transaction signature runs the preflight first.
  for (const fn of ['export async function prepareOwnerAction(', 'export async function signAndSubmit(', 'export async function prepareDeployVault(', 'export async function signAndSubmitDeploy(', 'export async function prepareDepositVault(', 'export async function signAndSubmitDeposit(']) {
    const body = vault.slice(vault.indexOf(fn))
    assert.ok(body.startsWith(fn), `${fn} moved; find it again`)
    const sign = body.indexOf('signWithWallet(')
    const check = body.indexOf('walletPreflight(')
    assert.ok(check > 0 && (sign < 0 || check < sign), `${fn} can reach the wallet before the preflight`)
  }
  assert.equal([...vault.matchAll(/signer\.signTransaction\b|signStellarTransaction\(/g)].length, 3, 'a second place signs transactions; route it through signWithWallet')
  // An unknown network is treated as real money, so the gate fails closed.
  assert.match(repo('src/lib/stellar/vault-direct.ts'), /return build \? build\.realMoney : true/)
  // The tick lives in memory only: a reload asks again.
  const ack = repo('src/lib/stellar/mainnet-ack.ts')
  assert.doesNotMatch(ack, /localStorage|sessionStorage/)
  for (const fact of [/USDC is real/, /no third-party audit/, /owner can never be changed/, /Circle can freeze USDC/]) assert.match(ack, fact)
  assert.match(repo('src/components/app/stellar/MainnetDisclosure.tsx'), /type="checkbox"[\s\S]*setMainnetAcknowledged\(e\.target\.checked\)/)
})

test('a policy set from the console on mainnet stays inside the coded limits, on both transports', () => {
  const vault = repo('src/lib/stellar/vault.ts')
  const prepare = vault.slice(vault.indexOf('export async function prepareOwnerAction('), vault.indexOf('/** True when a prepared envelope'))
  const limits = prepare.indexOf('await assertPolicyWithinLimits(input)')
  assert.ok(limits > 0, 'prepareOwnerAction no longer checks the mainnet limits')
  assert.ok(limits < prepare.indexOf("if (input.transport === 'direct')") && limits < prepare.indexOf("apiFetch('/api/stellar/vault/prepare'"), 'the limits are checked after a transport was already chosen')
  assert.match(vault, /if \(input\.action !== 'set_policy' \|\| !isRealMoney\(input\.network\)\) return/)
  // On real money the owner signs what the browser built, never an envelope from our backend.
  const browserBuilt = prepare.indexOf('if (isRealMoney(input.network)) return prepareOwnerActionDirect(input)')
  assert.ok(browserBuilt > limits, 'a mainnet owner call is no longer built in the browser')
  assert.ok(browserBuilt < prepare.indexOf("apiFetch('/api/stellar/vault/prepare'"), 'the backend is asked to build a mainnet owner call before the browser path is taken')
})

test('the vault page opens mainnet controls only for the owner the ledger names, and keeps the first mainnet vault view-only', () => {
  const page = repo('src/routes/app/StellarVault.tsx')
  const section = page.slice(page.indexOf('function OwnerSection('))
  assert.ok(section.startsWith('function OwnerSection('), 'OwnerSection moved; find it again')
  // Real money unless both the registry flag and the backend read say testnet.
  assert.match(section, /const realMoney = vault\.realMoney \|\| !testnet/)
  // The first contract version stays view-only, before any wallet state is looked at.
  const firstVersion = section.indexOf('if (realMoney && firstVersion)')
  const notOwner = section.indexOf("if (realMoney && (!signerAddress || signerAddress !== vault.owner) && vault.ownerKind !== 'smart-account')")
  assert.ok(firstVersion > 0 && notOwner > firstVersion, 'the view-only answers for mainnet moved or changed order')
  // Two mounts of the controls: the real-money one sits behind the ledger read and the tick.
  const mounts = [...section.matchAll(/<OwnerControls /g)].map((m) => m.index)
  assert.equal(mounts.length, 2, 'OwnerControls is mounted a different number of times; check each mount against the mainnet gate')
  const gated = section.slice(section.indexOf('if (realMoney) {'), mounts[0])
  assert.match(gated, /if \(ledgerOwner\.state === 'failed' \|\| ledgerOwner\.owner !== signerAddress\)/)
  assert.match(gated, /<MainnetDisclosure id="stellar-mainnet-ack-owner" \/>\s+\{ticked \? \(\s+$/)
  assert.ok(section.indexOf('if (realMoney) {') < mounts[0] && mounts[0] < mounts[1])
  // The ledger read is the browser's own, straight from a public RPC.
  const hook = repo('src/components/app/stellar/useLedgerOwner.ts')
  assert.match(hook, /tx\.readVaultOwner\(\{ rpcUrls: rpcUrlsFor\(build\), networkPassphrase: build\.networkPassphrase, contract \}\)/)
  assert.doesNotMatch(hook, /apiFetch/)
})

test('the create-a-vault form starts on testnet and disables the mainnet button with the one sentence while no build is recorded', () => {
  const form = repo('src/components/app/stellar/DeployVault.tsx')
  assert.match(form, /useState<string>\(chains\.find\(\(c\) => c\.testnet\)\?\.caip2 \?\? /, 'the network switch no longer starts on testnet')
  assert.match(form, /const open = Boolean\(build\?\.newVaultWasmHash\)/)
  assert.match(form, /<button type="submit" disabled=\{!open \|\| needsTick \|\| busy !== null\}/)
  assert.match(form, /\{build\?\.newVaultClosedReason \?\? 'New vaults are not open on this network\.'\}/)
  assert.match(form, /\{build\?\.realMoney && <MainnetDisclosure id="stellar-mainnet-ack-deploy" \/>\}/)
  // The allowlist is set with the contract's own two functions, straight from the browser.
  assert.match(form, /action: 'set_allowed', args: \{ payee: who, allowed: true \}, transport: 'direct'/)
  assert.match(form, /action: 'set_policy',\s+args: \{ dailyCapUsd: Number\(c\.dailyCap\), autoApproveUsd: Number\(c\.perPayment\), allowlistEnabled: true \},\s+transport: 'direct'/)
})
