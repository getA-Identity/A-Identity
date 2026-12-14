import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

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
const repoUrl = (rel: string) => new URL(`../../${rel}`, import.meta.url)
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
