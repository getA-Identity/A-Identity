/**
 * Passkey sign-in for an account that already exists.
 *
 * The feature in one paragraph. A person signs in the way they always have (a wallet
 * signature or an emailed magic link), opens their profile, and adds a passkey. Later they
 * sign in with that passkey alone, and the session they get is the SAME account with the
 * SAME standing their original sign-in had: a passkey added from an email session issues an
 * email session for that email, one added from a wallet session issues a wallet session for
 * that exact address. A passkey never creates an account and never grants more than the
 * account already had, so it adds a faster door and no new kind of identity.
 *
 * Why adding one needs a verified session: the passkey is bound to whoever is signed in when
 * it is created. A guest session names any email its bearer typed, so if a guest could add a
 * passkey, anyone could plant one on somebody else's email and then sign in as them. The
 * route refuses that before any option is generated.
 *
 * WebAuthn verification is @simplewebauthn/server, the server half of the same library the
 * browser already uses (@simplewebauthn/browser in the site). Nothing here reimplements a
 * signature check. What is ours: which origin and relying party the server accepts, the
 * single-use challenge store, which account a challenge was minted for, and what a verified
 * response is allowed to turn into.
 *
 * Configuration, and its honest absence. The relying party is the site the person sees, not
 * this backend: production is served same-origin through a proxy, so the browser's origin is
 * the site. It is read from APP_URL (the same variable the magic link uses), or from
 * PASSKEY_ORIGINS and PASSKEY_RP_ID when set. On a production-like host with neither, every
 * passkey endpoint answers 501 with the reason instead of guessing an origin.
 */
import { randomBytes } from 'node:crypto'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { isoBase64URL } from '@simplewebauthn/server/helpers'
import { isProdLike, isVerified, type Caller } from './auth.js'
import {
  MAX_PASSKEYS_PER_ACCOUNT,
  addUserPasskey,
  findPasskey,
  normalizeSubject,
  storedPasskeysOf,
  touchUserPasskey,
  webauthnUserIdOf,
  type PasskeySummary,
} from './platform.js'

/** Where a passkey may be used: the relying party id and every origin that may present one. */
export type PasskeyConfig = { rpID: string; rpName: string; origins: string[] }

/** A refusal, with the status the route answers it with. */
export type PasskeyRefusal = { ok: false; status: number; error: string }

const refuse = (status: number, error: string): PasskeyRefusal => ({ ok: false, status, error })

/** Local Vite dev, the only origin assumed without configuration, and never on a deploy. */
const DEV_ORIGIN = 'http://localhost:5173'

function originOf(raw: string): string | null {
  try {
    const u = new URL(raw.trim())
    return u.protocol === 'https:' || u.hostname === 'localhost' ? u.origin : null
  } catch {
    return null
  }
}

/**
 * Resolve the relying party from the environment, or say why it cannot be. Every origin must
 * be https (localhost excepted, as browsers do) and must sit on the rpID or a subdomain of it,
 * because a browser refuses any other pairing and a config that cannot work should fail here,
 * by name, rather than at a person's first attempt.
 */
export function passkeyConfig(env: NodeJS.ProcessEnv = process.env): PasskeyConfig | PasskeyRefusal {
  const listed = (env.PASSKEY_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const raw = listed.length > 0 ? listed : env.APP_URL ? [env.APP_URL] : isProdLike(env) ? [] : [DEV_ORIGIN]
  if (raw.length === 0) {
    return refuse(501, 'Passkey sign-in is not configured on this server: set APP_URL (or PASSKEY_ORIGINS) to the site origin.')
  }
  const origins: string[] = []
  for (const r of raw) {
    const o = originOf(r)
    if (!o) return refuse(501, `Passkey sign-in is misconfigured: ${r} is not an https origin.`)
    origins.push(o)
  }
  const rpID = (env.PASSKEY_RP_ID?.trim() || new URL(origins[0]).hostname).toLowerCase()
  for (const o of origins) {
    const host = new URL(o).hostname
    if (host !== rpID && !host.endsWith(`.${rpID}`)) {
      return refuse(501, `Passkey sign-in is misconfigured: ${o} is not on the relying party ${rpID}.`)
    }
  }
  return { rpID, rpName: 'A-Identity', origins }
}

// ── single-use challenges ──────────────────────────────────────────────────────

/**
 * Pending ceremonies, keyed by the challenge itself: 32 random bytes only the requester ever
 * sees, the same reasoning as the wallet sign-in nonces in http/auth-routes.ts. A challenge is
 * consumed by the first response that names it, verified or not: a failed ceremony in a
 * browser cannot be retried with the same options anyway, and a challenge that survives a
 * failure is one more thing to replay.
 */
type Pending =
  | { purpose: 'register'; subject: string; method: 'email' | 'wallet'; userId: string; exp: number }
  | { purpose: 'login'; exp: number }

const CHALLENGE_TTL_MS = 5 * 60 * 1000
const MAX_PENDING = 10_000
const pending = new Map<string, Pending>()

function remember(challenge: string, entry: Pending): void {
  const now = Date.now()
  if (pending.size >= MAX_PENDING) for (const [k, v] of pending) if (v.exp <= now) pending.delete(k)
  if (pending.size >= MAX_PENDING) {
    const oldest = pending.keys().next().value
    if (oldest !== undefined) pending.delete(oldest)
  }
  pending.set(challenge, entry)
}

/** The challenge a response answers, read from its clientDataJSON, or null if unreadable. */
function challengeIn(response: { response?: { clientDataJSON?: unknown } }): string | null {
  const raw = response?.response?.clientDataJSON
  if (typeof raw !== 'string' || raw.length > 4096) return null
  try {
    const c = (JSON.parse(isoBase64URL.toUTF8String(raw)) as { challenge?: unknown }).challenge
    return typeof c === 'string' && c.length > 0 ? c : null
  } catch {
    return null
  }
}

/** Take (and always delete) the pending entry for a challenge, if it is live and of this purpose. */
function take<P extends Pending['purpose']>(challenge: string | null, purpose: P): Extract<Pending, { purpose: P }> | null {
  if (!challenge) return null
  const entry = pending.get(challenge)
  pending.delete(challenge)
  if (!entry || entry.purpose !== purpose || entry.exp <= Date.now()) return null
  return entry as Extract<Pending, { purpose: P }>
}

/** A minimal shape check, so the library is never handed something that is not a credential at all. */
function looksLikeCredential(v: unknown): v is { id: string; rawId: string; type: string; response: Record<string, unknown> } {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return (
    typeof o.id === 'string' && o.id.length > 0 && o.id.length <= 1024 &&
    typeof o.rawId === 'string' && typeof o.type === 'string' &&
    Boolean(o.response) && typeof o.response === 'object'
  )
}

const STALE = 'This passkey request expired or was already used. Start again.'

// ── adding a passkey (verified session only) ───────────────────────────────────

/** Options for adding a passkey to the caller's own account. */
export async function passkeyRegistrationOptions(
  caller: Caller | null,
  cfg: PasskeyConfig,
): Promise<{ ok: true; options: PublicKeyCredentialCreationOptionsJSON } | PasskeyRefusal> {
  if (!caller) return refuse(401, 'Sign in first: a passkey is added to the account you are signed in to.')
  if (!isVerified(caller)) {
    return refuse(403, 'Verified sign-in required. Sign in with your wallet or an emailed magic link, then add a passkey.')
  }
  const method = caller.method as 'email' | 'wallet'
  const existing = storedPasskeysOf(caller.subject)
  if (existing.length >= MAX_PASSKEYS_PER_ACCOUNT) return refuse(400, `At most ${MAX_PASSKEYS_PER_ACCOUNT} passkeys per account. Remove one first.`)
  const userId = webauthnUserIdOf(caller.subject) ?? isoBase64URL.fromBuffer(randomBytes(32))
  const options = await generateRegistrationOptions({
    rpName: cfg.rpName,
    rpID: cfg.rpID,
    userName: caller.subject,
    userDisplayName: caller.subject,
    userID: isoBase64URL.toBuffer(userId),
    attestationType: 'none',
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports as AuthenticatorTransportFuture[] | undefined })),
    // A discoverable credential, so sign-in needs no username; user verification (a
    // fingerprint, a face, a device PIN) required, so a passkey is never just possession.
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    timeout: CHALLENGE_TTL_MS,
  })
  remember(options.challenge, { purpose: 'register', subject: caller.subject, method, userId, exp: Date.now() + CHALLENGE_TTL_MS })
  return { ok: true, options }
}

/** Verify the browser's answer to the registration options and store the passkey. */
export async function passkeyRegistrationVerify(
  caller: Caller | null,
  body: { response?: unknown; label?: unknown } | null,
  cfg: PasskeyConfig,
): Promise<{ ok: true; passkeys: PasskeySummary[]; note: string } | PasskeyRefusal> {
  if (!caller) return refuse(401, 'Sign in first: a passkey is added to the account you are signed in to.')
  if (!isVerified(caller)) return refuse(403, 'Verified sign-in required to add a passkey.')
  const response = body?.response
  if (!looksLikeCredential(response)) return refuse(400, 'response required: the credential the browser created')
  const entry = take(challengeIn(response as unknown as RegistrationResponseJSON), 'register')
  if (!entry) return refuse(400, STALE)
  // Minted for this account and no other: a challenge from one session cannot finish in another.
  if (entry.subject !== caller.subject) return refuse(403, 'Forbidden: this passkey request was started by a different account.')
  let info
  try {
    const v = await verifyRegistrationResponse({
      response: response as unknown as RegistrationResponseJSON,
      expectedChallenge: challengeIn(response as unknown as RegistrationResponseJSON) as string,
      expectedOrigin: cfg.origins,
      expectedRPID: cfg.rpID,
      requireUserVerification: true,
    })
    if (!v.verified) return refuse(400, 'The passkey could not be verified.')
    info = v.registrationInfo
  } catch (e) {
    return refuse(400, `The passkey could not be verified: ${(e as Error).message}`)
  }
  const label = typeof body?.label === 'string' && body.label.trim() ? body.label.trim() : undefined
  const r = addUserPasskey(
    entry.subject,
    {
      id: info.credential.id,
      publicKey: isoBase64URL.fromBuffer(info.credential.publicKey),
      counter: info.credential.counter,
      transports: info.credential.transports,
      method: entry.method,
      subject: entry.subject,
      backedUp: info.credentialBackedUp,
      label,
    },
    entry.userId,
    caller.subject,
  )
  if ('error' in r) return refuse(r.error.startsWith('Forbidden') ? 403 : 400, r.error)
  return { ok: true, ...r }
}

// ── signing in with a passkey (public) ─────────────────────────────────────────

/** Options for a passkey sign-in. No username: the person picks a passkey on their device. */
export async function passkeyLoginOptions(cfg: PasskeyConfig): Promise<{ ok: true; options: PublicKeyCredentialRequestOptionsJSON }> {
  const options = await generateAuthenticationOptions({ rpID: cfg.rpID, userVerification: 'required', timeout: CHALLENGE_TTL_MS })
  remember(options.challenge, { purpose: 'login', exp: Date.now() + CHALLENGE_TTL_MS })
  return { ok: true, options }
}

/**
 * Verify a passkey sign-in. On success, the account it signs in to and the kind of session it
 * gets, both exactly as stored when the passkey was added. The route turns that into a token.
 */
export async function passkeyLoginVerify(
  body: { response?: unknown } | null,
  cfg: PasskeyConfig,
): Promise<{ ok: true; subject: string; method: 'email' | 'wallet' } | PasskeyRefusal> {
  const response = body?.response
  if (!looksLikeCredential(response)) return refuse(400, 'response required: the assertion the browser produced')
  const challenge = challengeIn(response as unknown as AuthenticationResponseJSON)
  if (!take(challenge, 'login')) return refuse(400, STALE)
  const found = findPasskey(response.id)
  // One answer for an unknown passkey and a bad signature, so this cannot be used to probe
  // which credential ids exist.
  const NOPE = refuse(401, 'This passkey could not sign you in. Sign in another way and add it again from your profile.')
  if (!found) return NOPE
  const { subject: rowKey, passkey } = found
  // The user handle, when the authenticator sends one, must be this account's.
  const handle = (response.response as { userHandle?: unknown }).userHandle
  const expectedHandle = webauthnUserIdOf(rowKey)
  if (typeof handle === 'string' && handle && expectedHandle && handle !== expectedHandle) return NOPE
  let verified
  try {
    verified = await verifyAuthenticationResponse({
      response: response as unknown as AuthenticationResponseJSON,
      expectedChallenge: challenge as string,
      expectedOrigin: cfg.origins,
      expectedRPID: cfg.rpID,
      credential: {
        id: passkey.id,
        publicKey: isoBase64URL.toBuffer(passkey.publicKey),
        counter: passkey.counter,
        transports: passkey.transports as AuthenticatorTransportFuture[] | undefined,
      },
      requireUserVerification: true,
    })
  } catch {
    return NOPE
  }
  if (!verified.verified) return NOPE
  // Belt and braces: the stored spelling must still belong to the row it is stored on.
  if (normalizeSubject(passkey.subject) !== rowKey) return NOPE
  touchUserPasskey(rowKey, passkey.id, verified.authenticationInfo.newCounter)
  return { ok: true, subject: passkey.subject, method: passkey.method }
}

/** TEST-ONLY: forget every pending challenge. */
export function __resetPasskeyChallengesForTests(): void {
  pending.clear()
}
