import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { KeyRound, Loader2, Lock, Plus, Trash2 } from 'lucide-react'
import { BACKEND_UNREACHABLE } from '../../../lib/mcpBase'
import { addPasskey, listPasskeys, passkeyErrorText, passkeysSupported, removePasskey, type PasskeyRow } from '../../../lib/passkey-login'
import { authHeaders } from '../../../store/auth'

/**
 * The passkeys that can sign in to this account.
 *
 * A passkey is added here, while signed in with a wallet or an email link, and from then on it
 * signs in as this same account and nothing else. Only its public key is stored; the private
 * key stays on the device (or in the device's own passkey sync). Removing one stops it signing
 * in at once. A guest session cannot add one, because a guest has not proven the account.
 */
export default function Passkeys({ isGuest }: { isGuest: boolean }) {
  const [rows, setRows] = useState<PasskeyRow[] | null>(null)
  const [configured, setConfigured] = useState(true)
  const [reason, setReason] = useState<string | undefined>()
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [supported] = useState(passkeysSupported)

  const load = useCallback(async () => {
    try {
      const r = await listPasskeys(authHeaders())
      setRows(r.passkeys)
      setConfigured(r.configured)
      setReason(r.reason)
      setError(null)
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : BACKEND_UNREACHABLE)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const add = async () => {
    setBusy('add')
    setError(null)
    setNote(null)
    try {
      const r = await addPasskey(authHeaders())
      setRows(r.passkeys)
      setNote(r.note)
    } catch (e) {
      setError(passkeyErrorText(e, 'Could not add the passkey.'))
    } finally {
      setBusy(null)
    }
  }

  const remove = async (id: string) => {
    setBusy(id)
    setError(null)
    setNote(null)
    try {
      const r = await removePasskey(authHeaders(), id)
      setRows(r.passkeys)
      setNote(r.removed ? 'Passkey removed. It can no longer sign in.' : 'That passkey was already gone.')
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : BACKEND_UNREACHABLE)
    } finally {
      setBusy(null)
    }
  }

  const canAdd = !isGuest && configured && supported && busy === null

  return (
    <div className="mt-4 rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-foreground/80">Passkeys</h3>
          <p className="mt-0.5 text-xs text-foreground/55">
            Sign back in to this account with your fingerprint, face or device PIN. Only the public key is stored; the private key never leaves your device.
          </p>
        </div>
        <button
          type="button"
          onClick={add}
          disabled={!canAdd}
          className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {busy === 'add' ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Add a passkey
        </button>
      </div>

      {isGuest && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-warn/25 bg-warn/10 p-3 text-xs font-medium text-foreground/80">
          <Lock size={13} className="shrink-0 text-warn" />
          A guest session cannot add a passkey.
          <Link to="/login" className="font-semibold underline underline-offset-2 hover:text-foreground">
            Sign in with a wallet or an email link
          </Link>
        </div>
      )}
      {!isGuest && !configured && (
        <p className="mt-3 rounded-xl border border-warn/25 bg-warn/10 p-3 text-xs font-medium text-foreground/80">
          Passkeys are not turned on for this server yet.{reason ? ` ${reason}` : ''}
        </p>
      )}
      {!isGuest && configured && !supported && (
        <p className="mt-3 text-xs text-foreground/55">This browser cannot use passkeys. Try a current Chrome, Safari, Edge or Firefox.</p>
      )}

      <div className="mt-3 flex flex-col gap-2">
        {rows === null && !error && <p className="text-xs text-foreground/45">Loading...</p>}
        {rows !== null && rows.length === 0 && !isGuest && configured && (
          <p className="text-xs text-foreground/45">No passkey on this account yet.</p>
        )}
        {(rows ?? []).map((p) => (
          <div key={p.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-background/40 px-3.5 py-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-border bg-background/60">
              <KeyRound size={17} className="text-foreground/55" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-foreground">{p.label ?? 'Passkey'}</div>
              <div className="mt-0.5 text-xs text-foreground/50">
                Added {p.createdAt.slice(0, 10)}
                {p.lastUsedAt ? `, last used ${p.lastUsedAt.slice(0, 10)}` : ', not used yet'}
                {p.backedUp ? ', synced across your devices' : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => remove(p.id)}
              disabled={isGuest || busy !== null}
              className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs font-semibold text-foreground/60 transition-colors hover:border-danger/40 hover:text-danger disabled:opacity-50"
            >
              {busy === p.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />} Remove
            </button>
          </div>
        ))}
      </div>

      {note && <p className="mt-3 text-xs font-medium text-ok">{note}</p>}
      {error && (
        <p role="alert" className="mt-3 text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
