/**
 * Passkey sign-in, the browser half (the server half is mcp/src/passkey-login.ts).
 *
 * A passkey here is a faster way back in to an account that already exists: it is added from
 * the profile while signed in with a wallet or an email link, and it signs in as that same
 * account. It never creates one. The WebAuthn calls are @simplewebauthn/browser, loaded only
 * when a passkey is actually used so the sign-in page does not carry it.
 *
 * This module takes auth headers as an argument instead of importing the auth store, so the
 * store can import it without a cycle.
 */
import { apiFetch, readJson } from './api'
import type { Ecosystem } from './wallet/types'

export type PasskeyRow = { id: string; label?: string; backedUp: boolean; createdAt: string; lastUsedAt?: string }

export type PasskeySession = {
  token: string
  user: { email: string; name: string }
  method: 'email' | 'wallet'
  ecosystem: Ecosystem | null
}

const jsonHeaders = (extra: Record<string, string> = {}) => ({ 'Content-Type': 'application/json', ...extra })

/** True when this browser can use passkeys at all. */
export function passkeysSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.PublicKeyCredential === 'function'
}

/** A plain sentence for a failed passkey prompt, instead of a DOMException name. */
export function passkeyErrorText(e: unknown, fallback = 'The passkey did not work. Try again.'): string {
  const name = (e as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'AbortError') return 'The passkey prompt was closed or timed out. Nothing was changed.'
  if (name === 'InvalidStateError') return 'This device already holds a passkey for this account.'
  if (name === 'SecurityError') return 'This browser refused the passkey for this site.'
  return e instanceof Error && e.message ? e.message : fallback
}

/** A short name for the passkey from the device it was made on. Display only. */
function deviceLabel(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  const device = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'Mac'
          : /Windows/.test(ua)
            ? 'Windows'
            : /Linux/.test(ua)
              ? 'Linux'
              : 'This device'
  return device
}

async function post<T>(path: string, body: unknown, headers: Record<string, string> = {}): Promise<T> {
  const res = await apiFetch(path, { method: 'POST', headers: jsonHeaders(headers), body: JSON.stringify(body ?? {}) })
  const data = await readJson<T & { error?: string }>(res)
  if (!res.ok) throw new Error(data.error ?? `The server refused the passkey request (${res.status}).`)
  return data
}

/** Sign in with a passkey on this device. No username: the device offers the passkeys it holds for this site. */
export async function signInWithPasskey(): Promise<PasskeySession> {
  const { options } = await post<{ options: Parameters<typeof import('@simplewebauthn/browser').startAuthentication>[0]['optionsJSON'] }>(
    '/api/auth/passkey/login/options',
    {},
  )
  const { startAuthentication } = await import('@simplewebauthn/browser')
  const response = await startAuthentication({ optionsJSON: options })
  return post<PasskeySession>('/api/auth/passkey/login/verify', { response })
}

/** Add a passkey on this device to the signed-in account. */
export async function addPasskey(headers: Record<string, string>): Promise<{ passkeys: PasskeyRow[]; note: string }> {
  const { options } = await post<{ options: Parameters<typeof import('@simplewebauthn/browser').startRegistration>[0]['optionsJSON'] }>(
    '/api/auth/passkey/register/options',
    {},
    headers,
  )
  const { startRegistration } = await import('@simplewebauthn/browser')
  const response = await startRegistration({ optionsJSON: options })
  return post('/api/auth/passkey/register/verify', { response, label: deviceLabel() }, headers)
}

/** The passkeys on the signed-in account, and whether this server has passkeys turned on at all. */
export async function listPasskeys(headers: Record<string, string>): Promise<{ configured: boolean; verified: boolean; passkeys: PasskeyRow[]; reason?: string }> {
  const res = await apiFetch('/api/auth/passkey/list', { headers })
  const data = await readJson<{ configured?: boolean; verified?: boolean; passkeys?: PasskeyRow[]; reason?: string; error?: string }>(res)
  if (!res.ok) throw new Error(data.error ?? 'Could not load your passkeys.')
  return { configured: data.configured !== false, verified: Boolean(data.verified), passkeys: data.passkeys ?? [], reason: data.reason }
}

/** Remove a passkey from the signed-in account. It stops signing in at once. */
export async function removePasskey(headers: Record<string, string>, id: string): Promise<{ passkeys: PasskeyRow[]; removed: boolean }> {
  return post('/api/auth/passkey/remove', { id }, headers)
}
