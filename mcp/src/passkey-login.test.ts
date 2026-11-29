import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomBytes, sign as edSign, type KeyObject } from 'node:crypto'
import { isoBase64URL, isoCBOR } from '@simplewebauthn/server/helpers'

import { verifyToken, type Caller } from './auth.js'
import {
  __resetPasskeyChallengesForTests,
  passkeyConfig,
  passkeyLoginOptions,
  passkeyLoginVerify,
  passkeyRegistrationOptions,
  passkeyRegistrationVerify,
  type PasskeyConfig,
} from './passkey-login.js'
import { __resetPlatformStateForTests, getUserPasskeys, removeUserPasskey } from './platform.js'
import { handleAuthRoutes } from './http/auth-routes.js'
import type { RouteCtx } from './http/shared.js'

/**
 * Passkey sign-in, driven by a real software authenticator.
 *
 * Every response below is what a browser would send: a P-256 key made at runtime, a CBOR
 * attestation object, an authenticator data block with the rpId hash and flags, and an ECDSA
 * signature over authenticatorData || SHA-256(clientDataJSON). The library verifies them for
 * real. A test that stubbed the verifier would pass against a server that accepts anything,
 * which is the one server this must never be.
 */

const ORIGIN = 'https://a-identity.xyz'
const CFG: PasskeyConfig = { rpID: 'a-identity.xyz', rpName: 'A-Identity', origins: [ORIGIN] }

const b64u = (b: Uint8Array) => isoBase64URL.fromBuffer(new Uint8Array(b))
const sha256 = (b: Uint8Array | string) => new Uint8Array(createHash('sha256').update(b).digest())

/** A passkey on a pretend device: one P-256 key, one credential id, one signature counter. */
class SoftAuthenticator {
  readonly credId = new Uint8Array(randomBytes(32))
  private readonly key: { privateKey: KeyObject; publicKey: KeyObject }
  private counter = 0
  userHandle?: string
  constructor(private readonly opts: { counter?: boolean; uv?: boolean } = {}) {
    this.key = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  }
  get id() {
    return b64u(this.credId)
  }
  private authData(rpID: string, attested: boolean): Uint8Array {
    const flags = 0x01 | (this.opts.uv === false ? 0 : 0x04) | (attested ? 0x40 : 0) | 0x08 | 0x10
    if (this.opts.counter !== false) this.counter += 1
    const count = Buffer.alloc(4)
    count.writeUInt32BE(this.opts.counter === false ? 0 : this.counter)
    const parts: Uint8Array[] = [sha256(rpID), Uint8Array.of(flags), count]
    if (attested) {
      const jwk = this.key.publicKey.export({ format: 'jwk' }) as { x: string; y: string }
      const cose = isoCBOR.encode(
        new Map<number, number | Uint8Array>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, isoBase64URL.toBuffer(jwk.x)],
          [-3, isoBase64URL.toBuffer(jwk.y)],
        ]),
      )
      const len = Buffer.alloc(2)
      len.writeUInt16BE(this.credId.length)
      parts.push(new Uint8Array(16), len, this.credId, cose)
    }
    return new Uint8Array(Buffer.concat(parts))
  }
  register(options: { challenge: string; user: { id: string } }, origin = ORIGIN, rpID = 'a-identity.xyz') {
    this.userHandle = options.user.id
    const clientDataJSON = JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin, crossOrigin: false })
    const attestationObject = isoCBOR.encode(
      new Map<string, unknown>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', this.authData(rpID, true)],
      ]) as never,
    )
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      response: { clientDataJSON: b64u(Buffer.from(clientDataJSON)), attestationObject: b64u(attestationObject), transports: ['internal'] },
      clientExtensionResults: {},
    }
  }
  assert(options: { challenge: string }, origin = ORIGIN, rpID = 'a-identity.xyz') {
    const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: options.challenge, origin, crossOrigin: false }))
    const authenticatorData = this.authData(rpID, false)
    const signature = edSign('sha256', Buffer.concat([authenticatorData, sha256(clientDataJSON)]), this.key.privateKey)
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      response: {
        clientDataJSON: b64u(clientDataJSON),
        authenticatorData: b64u(authenticatorData),
        signature: b64u(signature),
        userHandle: this.userHandle,
      },
      clientExtensionResults: {},
    }
  }
}

const EMAIL: Caller = { subject: 'ada@example.com', method: 'email' }

function fresh() {
  __resetPlatformStateForTests()
  __resetPasskeyChallengesForTests()
}

/** Add a passkey to an account, the way the profile screen does. */
async function addPasskey(caller: Caller, device = new SoftAuthenticator()) {
  const o = await passkeyRegistrationOptions(caller, CFG)
  assert.ok(o.ok, JSON.stringify(o))
  const r = await passkeyRegistrationVerify(caller, { response: device.register(o.options), label: 'Laptop' }, CFG)
  assert.ok(r.ok, JSON.stringify(r))
  return device
}

/** Sign in with a passkey, the way the login screen does. */
async function signIn(device: SoftAuthenticator, origin = ORIGIN) {
  const o = await passkeyLoginOptions(CFG)
  return passkeyLoginVerify({ response: device.assert(o.options, origin) }, CFG)
}

// -- configuration ----------------------------------------------------------------------

test('the relying party comes from APP_URL, and a deploy without one says so instead of guessing', () => {
  const ok = passkeyConfig({ APP_URL: 'https://a-identity.xyz/' } as NodeJS.ProcessEnv)
  assert.deepEqual(ok, { rpID: 'a-identity.xyz', rpName: 'A-Identity', origins: ['https://a-identity.xyz'] })
  const prodNoUrl = passkeyConfig({ RENDER: 'true' } as NodeJS.ProcessEnv)
  assert.ok('error' in prodNoUrl && prodNoUrl.status === 501 && /not configured/.test(prodNoUrl.error))
  // Local dev with nothing set is the Vite origin, and only there.
  assert.deepEqual(passkeyConfig({} as NodeJS.ProcessEnv), { rpID: 'localhost', rpName: 'A-Identity', origins: ['http://localhost:5173'] })
  // Plain http off localhost, and an origin off the relying party, both fail by name.
  assert.ok('error' in passkeyConfig({ APP_URL: 'http://a-identity.xyz' } as NodeJS.ProcessEnv))
  const off = passkeyConfig({ PASSKEY_ORIGINS: 'https://a-identity.xyz,https://evil.example', PASSKEY_RP_ID: 'a-identity.xyz' } as NodeJS.ProcessEnv)
  assert.ok('error' in off && /not on the relying party/.test(off.error))
  // A subdomain of the relying party is fine.
  const www = passkeyConfig({ PASSKEY_ORIGINS: 'https://a-identity.xyz,https://www.a-identity.xyz' } as NodeJS.ProcessEnv)
  assert.ok('rpID' in www && www.rpID === 'a-identity.xyz' && www.origins.length === 2)
})

// -- who may add one ----------------------------------------------------------------------

test('only a verified session can add a passkey: a guest naming your email cannot plant one', async () => {
  fresh()
  const none = await passkeyRegistrationOptions(null, CFG)
  assert.ok(!none.ok && none.status === 401)
  const guest = await passkeyRegistrationOptions({ subject: 'ada@example.com', method: 'guest' }, CFG)
  assert.ok(!guest.ok && guest.status === 403)
  // And the verify half refuses a guest even holding a response.
  const v = await passkeyRegistrationVerify({ subject: 'ada@example.com', method: 'guest' }, { response: {} }, CFG)
  assert.ok(!v.ok && v.status === 403)
  assert.deepEqual(getUserPasskeys('ada@example.com'), [])
})

test('a registration started by one account cannot be finished by another', async () => {
  fresh()
  const o = await passkeyRegistrationOptions(EMAIL, CFG)
  assert.ok(o.ok)
  const device = new SoftAuthenticator()
  const mallory: Caller = { subject: 'mallory@example.com', method: 'email' }
  const r = await passkeyRegistrationVerify(mallory, { response: device.register(o.options) }, CFG)
  assert.ok(!r.ok && r.status === 403, JSON.stringify(r))
  assert.deepEqual(getUserPasskeys('mallory@example.com'), [])
  assert.deepEqual(getUserPasskeys('ada@example.com'), [])
})

test('a passkey created for another site is refused when it is added', async () => {
  fresh()
  const o = await passkeyRegistrationOptions(EMAIL, CFG)
  assert.ok(o.ok)
  const r = await passkeyRegistrationVerify(EMAIL, { response: new SoftAuthenticator().register(o.options, 'https://evil.example', 'evil.example') }, CFG)
  assert.ok(!r.ok && r.status === 400)
  assert.deepEqual(getUserPasskeys('ada@example.com'), [])
})

test('a passkey without user verification is refused: possession alone is not a sign-in', async () => {
  fresh()
  const o = await passkeyRegistrationOptions(EMAIL, CFG)
  assert.ok(o.ok)
  const r = await passkeyRegistrationVerify(EMAIL, { response: new SoftAuthenticator({ uv: false }).register(o.options) }, CFG)
  assert.ok(!r.ok && r.status === 400)
})

// -- signing in -------------------------------------------------------------------------

test('an email account signs back in with its passkey, as the same email session', async () => {
  fresh()
  const device = await addPasskey(EMAIL)
  const shown = getUserPasskeys('ada@example.com')
  assert.equal(shown.length, 1)
  assert.equal(shown[0].label, 'Laptop')
  assert.equal(shown[0].lastUsedAt, undefined)
  // The display row never carries the key material.
  assert.equal('publicKey' in shown[0], false)
  const r = await signIn(device)
  assert.deepEqual(r, { ok: true, subject: 'ada@example.com', method: 'email' })
  assert.ok(getUserPasskeys('ada@example.com')[0].lastUsedAt)
})

test('a Stellar wallet account gets back its address in its own case, which is what owns its agents', async () => {
  fresh()
  // Stellar strkeys are upper case and case-sensitive; agent.owner is compared byte for byte.
  const stellar: Caller = { subject: 'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H', method: 'wallet' }
  const device = await addPasskey(stellar)
  const r = await signIn(device)
  assert.deepEqual(r, { ok: true, subject: stellar.subject, method: 'wallet' })
})

test('a sign-in challenge works once: replaying the same assertion is refused', async () => {
  fresh()
  const device = await addPasskey(EMAIL)
  const o = await passkeyLoginOptions(CFG)
  const assertion = device.assert(o.options)
  assert.equal((await passkeyLoginVerify({ response: assertion }, CFG)).ok, true)
  const again = await passkeyLoginVerify({ response: assertion }, CFG)
  assert.ok(!again.ok && again.status === 400)
})

test('a sign-in from another origin, an unknown passkey, or a forged signature all get the same refusal', async () => {
  fresh()
  const device = await addPasskey(EMAIL)
  const phished = await signIn(device, 'https://evil.example')
  assert.ok(!phished.ok && phished.status === 401)
  const stranger = await signIn(new SoftAuthenticator())
  assert.ok(!stranger.ok && stranger.status === 401)
  assert.equal(stranger.ok === false && phished.ok === false && stranger.error === phished.error, true)
  // Right credential id, wrong key: a forged assertion.
  const forger = new SoftAuthenticator()
  Object.assign(forger, { credId: device.credId, userHandle: device.userHandle })
  const forged = await signIn(forger)
  assert.ok(!forged.ok && forged.status === 401)
})

test('a signature counter that goes backwards is refused, the sign of a cloned key', async () => {
  fresh()
  const device = await addPasskey(EMAIL)
  assert.equal((await signIn(device)).ok, true)
  // Rewind the device's counter below what the server last saw.
  Object.assign(device, { counter: 0 })
  const cloned = await signIn(device)
  assert.ok(!cloned.ok && cloned.status === 401)
})

test('a passkey belongs to one account only, and once removed it signs in to nothing', async () => {
  fresh()
  const device = await addPasskey(EMAIL)
  // The same credential offered to a second account is refused.
  const bob: Caller = { subject: 'bob@example.com', method: 'email' }
  const o = await passkeyRegistrationOptions(bob, CFG)
  assert.ok(o.ok)
  const twice = await passkeyRegistrationVerify(bob, { response: device.register(o.options) }, CFG)
  assert.ok(!twice.ok && twice.status === 403)
  // Someone else cannot remove it; its owner can.
  assert.ok('error' in removeUserPasskey('ada@example.com', device.id, 'bob@example.com'))
  const removed = removeUserPasskey('ada@example.com', device.id, 'ada@example.com')
  assert.ok(!('error' in removed) && removed.removed)
  const r = await signIn(device)
  assert.ok(!r.ok && r.status === 401)
})

// -- the routes ---------------------------------------------------------------------------

async function call(method: 'GET' | 'POST', path: string, body: unknown, caller: Caller | null) {
  const out: { status?: number; body?: Record<string, unknown>; cookie?: string } = {}
  const res = {
    setHeader: (k: string, v: string) => {
      if (k === 'Set-Cookie') out.cookie = v
    },
    writeHead(status: number) {
      out.status = status
      return this
    },
    end: (payload?: string) => {
      if (payload) out.body = JSON.parse(payload) as Record<string, unknown>
    },
  } as never
  const req = {
    method,
    headers: {},
    on(event: string, cb: (arg?: unknown) => void) {
      if (event === 'data') cb(Buffer.from(JSON.stringify(body ?? {})))
      if (event === 'end') cb()
      return this
    },
  } as never
  const ctx: RouteCtx = { req, res, url: new URL(`http://localhost${path}`), caller, callerId: caller?.subject }
  assert.equal(await handleAuthRoutes(ctx), true, `${method} ${path} is an auth route`)
  return out
}

test('the routes: add from a verified session, sign in signed out, and get a session for the same account', async () => {
  fresh()
  const prior = process.env.APP_URL
  process.env.APP_URL = ORIGIN
  try {
    const guest = await call('POST', '/api/auth/passkey/register/options', {}, { subject: 'ada@example.com', method: 'guest' })
    assert.equal(guest.status, 403)
    const o = await call('POST', '/api/auth/passkey/register/options', {}, EMAIL)
    assert.equal(o.status, 200, JSON.stringify(o.body))
    const device = new SoftAuthenticator()
    const added = await call('POST', '/api/auth/passkey/register/verify', { response: device.register(o.body?.options as never), label: 'Phone' }, EMAIL)
    assert.equal(added.status, 200, JSON.stringify(added.body))
    const listed = await call('GET', '/api/auth/passkey/list', null, EMAIL)
    assert.equal((listed.body?.passkeys as unknown[]).length, 1)
    // A guest sees no passkeys, even naming the account.
    const peek = await call('GET', '/api/auth/passkey/list', null, { subject: 'ada@example.com', method: 'guest' })
    assert.deepEqual(peek.body?.passkeys, [])

    const lo = await call('POST', '/api/auth/passkey/login/options', {}, null)
    assert.equal(lo.status, 200)
    const signed = await call('POST', '/api/auth/passkey/login/verify', { response: device.assert(lo.body?.options as never) }, null)
    assert.equal(signed.status, 200, JSON.stringify(signed.body))
    assert.deepEqual(verifyToken(String(signed.body?.token)), { subject: 'ada@example.com', method: 'email' })
    assert.ok(signed.cookie, 'the session cookie is set, like every other sign-in')

    // Removing it is the verified owner's call.
    const rmGuest = await call('POST', '/api/auth/passkey/remove', { id: device.id }, { subject: 'ada@example.com', method: 'guest' })
    assert.equal(rmGuest.status, 403)
    const rm = await call('POST', '/api/auth/passkey/remove', { id: device.id }, EMAIL)
    assert.equal(rm.status, 200)
    assert.deepEqual(getUserPasskeys('ada@example.com'), [])
  } finally {
    if (prior === undefined) delete process.env.APP_URL
    else process.env.APP_URL = prior
  }
})

test('the routes on a deploy with no site origin: a labeled 501, never a guessed relying party', async () => {
  fresh()
  const saved = { APP_URL: process.env.APP_URL, RENDER: process.env.RENDER, PASSKEY_ORIGINS: process.env.PASSKEY_ORIGINS }
  delete process.env.APP_URL
  delete process.env.PASSKEY_ORIGINS
  process.env.RENDER = 'true'
  try {
    const r = await call('POST', '/api/auth/passkey/login/options', {}, null)
    assert.equal(r.status, 501)
    assert.equal(r.body?.configured, false)
    const listed = await call('GET', '/api/auth/passkey/list', null, null)
    assert.equal(listed.status, 200)
    assert.equal(listed.body?.configured, false)
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
})
