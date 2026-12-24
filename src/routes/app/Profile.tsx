import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Lock, ShieldCheck } from 'lucide-react'
import AppPage from '../../components/app/AppPage'
import { apiFetch, explainError, readJson } from '../../lib/api'
import { noteRead } from '../../lib/platformAgents'
import { BACKEND_UNREACHABLE } from '../../lib/mcpBase'
import { authHeaders, useAuth } from '../../store/auth'
import { LOGO_PX, logoErrorText, resizeLogoToDataUrl } from '../../components/app/agent/logo-image'
import { publishUserAvatarChanged } from './AppLayout'
import LinkedWallets from '../../components/app/profile/LinkedWallets'
import PictureDrop from '../../components/app/agent/PictureDrop'
import { Notice } from '../../components/site/Notice'
import { Tag } from '../../components/site/Tag'
import { Button } from '../../components/ui/button'
import { DisplayHeading } from '../../components/ui/display'
import { Panel } from '../../components/ui/panel'
import { Skeleton } from '../../components/ui/skeleton'

/**
 * Your own account, as opposed to the agents you own: a photo, an honest line about what your
 * session can do, and the wallets you proved control of. Anything else about the account belongs
 * to the screen that owns it.
 *
 * The picture takes the same road an agent logo takes: the same browser-side resize (so the
 * original file never leaves this machine), the same server-side check and the same size bound.
 * What is shown here is only ever what the server confirmed it stored.
 */

const jsonHeaders = () => ({ 'Content-Type': 'application/json', ...authHeaders() })

/**
 * explainError's 403 copy is written about AGENT ownership ("register your own agent
 * first"), which would be the wrong sentence on this screen. The only 403 the platform
 * itself writes here is about your own account, so its own words are the honest ones.
 */
function refusalText(status: number, bodyError?: string): string {
  if (status === 403 && bodyError?.startsWith('Forbidden:')) {
    const msg = bodyError.slice('Forbidden:'.length).trim()
    if (msg) return `${msg[0].toUpperCase()}${msg.slice(1)}${msg.endsWith('.') ? '' : '.'}`
  }
  return explainError(status, bodyError)
}

export default function Profile() {
  const user = useAuth((s) => s.user)
  const verified = useAuth((s) => s.verified)
  const isGuest = Boolean(user) && !verified

  const [avatar, setAvatar] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  // What the server currently holds for this account. A cold or unreachable backend is
  // reported, not thrown: the screen still renders with the initials disc.
  useEffect(() => {
    let alive = true
    apiFetch('/api/user/profile')
      .then(async (res) => {
        const data = await readJson<{ profile?: { avatarUrl?: string } | null } | null>(res)
        if (!alive) return
        // The server always names the profile, or null for none. Without it "no photo yet" is a guess.
        const ok = res.ok && data?.profile !== undefined
        noteRead('profile', ok)
        if (!ok) {
          setError('Your photo could not be read. Try again in a moment.')
          return
        }
        setAvatar(data.profile?.avatarUrl ?? null)
      })
      .catch(() => {
        if (!alive) return
        noteRead('profile', false)
        setError(BACKEND_UNREACHABLE)
      })
      .finally(() => {
        if (alive) setLoaded(true)
      })
    return () => {
      alive = false
    }
  }, [])

  /** One write for both directions: a data URL sets the photo, null removes it. */
  const send = async (next: string | null) => {
    setBusy(next === null ? 'remove' : 'save')
    setError(null)
    setNote(null)
    try {
      const res = await apiFetch('/api/user/avatar', {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify({ avatarUrl: next }),
        onWaking: () => setNote('Our server is waking up...'),
      })
      const data = await readJson<{
        user?: { avatarUrl?: string }
        avatar?: string
        note?: string
        error?: string
      }>(res)
      if (!res.ok) {
        setNote(null)
        setError(refusalText(res.status, data.error))
        return
      }
      // The stored value comes back from the server, so the preview and the shell's disc
      // both move only once the write is real.
      const stored = data.user?.avatarUrl ?? null
      setAvatar(stored)
      publishUserAvatarChanged(stored)
      setNote(data.note ?? 'Saved.')
    } catch {
      setNote(null)
      setError(BACKEND_UNREACHABLE)
    } finally {
      setBusy(null)
    }
  }

  const onPick = (file: File | undefined) => {
    setError(null)
    setNote(null)
    if (!file) return
    resizeLogoToDataUrl(file)
      .then(send)
      .catch((err) => setError(logoErrorText(err)))
  }

  const name = user?.name ?? 'Signed in'
  const account = user?.email ?? ''
  const disabled = busy !== null || isGuest

  const initials =
    name
      .split(' ')
      .map((p) => p[0])
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'AI'

  return (
    <AppPage
      tone="sand"
      title="Profile"
      description="Your account in this console: who you are signed in as, the photo shown on your avatar, and the wallets you proved are yours."
    >
      <div className="grid gap-[var(--gap)] xl:grid-cols-12">
        {/* Who you are, and what this session is allowed to do. */}
        <Panel tone="ink" className="flex min-w-0 flex-col xl:col-span-4">
          <div className="grid h-28 w-28 shrink-0 place-items-center overflow-hidden rounded-full bg-foreground text-section font-semibold text-background">
            {avatar ? <img src={avatar} alt="Your profile photo" className="h-full w-full object-cover" /> : loaded ? initials : <Skeleton className="h-full w-full rounded-full" />}
          </div>
          <div className="min-h-8 flex-1" />
          <h2 className="text-title font-semibold [overflow-wrap:anywhere]">{name}</h2>
          {account && <p className="mt-1 text-body text-foreground/80 [overflow-wrap:anywhere]">{account}</p>}
          <Tag tone={verified ? 'live' : 'careful'} className="mt-4 w-fit gap-2 py-1">
            {verified ? <ShieldCheck size={16} aria-hidden="true" className="shrink-0" /> : <Lock size={16} aria-hidden="true" className="shrink-0" />}
            {verified ? 'Signed in, so changes here are saved' : 'Guest, so you can only look'}
          </Tag>
        </Panel>

        <Panel className="min-w-0 xl:col-span-8">
            <DisplayHeading size="title" as="h2">
              Profile photo
            </DisplayHeading>
            <p className="mt-2 text-body text-foreground/80">
              Shown on your avatar in this console. It belongs to your account, not to any agent you own, and it is not published anywhere your agents appear.
            </p>
            {isGuest ? (
              <Notice
                tone="careful"
                className="mt-5"
                title="A guest session cannot save a photo."
                action={
                  <Button asChild variant="secondary">
                    <Link to="/login">Sign in with your wallet or an email link</Link>
                  </Button>
                }
              />
            ) : (
              <>
                <div className="mt-5">
                  <PictureDrop
                    title={busy === 'save' ? 'Uploading...' : avatar ? 'Replace the photo' : 'Upload a photo'}
                    help={`Press here or drop a file. Square works best; it is resized to ${LOGO_PX}px in your browser, so the original never leaves this machine.`}
                    busy={busy === 'save'}
                    disabled={disabled}
                    onFile={onPick}
                  />
                </div>
                <div className="mt-2 flex min-h-11 flex-wrap items-center gap-x-5 text-small" aria-live="polite">
                  {avatar ? (
                    <Button type="button" variant="ghost" size="sm" onClick={() => send(null)} disabled={disabled} className="-ml-3">
                      {busy === 'remove' ? 'Removing...' : 'Remove the photo'}
                    </Button>
                  ) : (
                    loaded && !error && !note && <span className="text-foreground/75">No photo yet. Your initials are shown instead.</span>
                  )}
                  {error && <span className="font-medium text-danger">{error}</span>}
                  {!error && note && (
                    <span className="inline-flex items-center gap-2 font-medium text-ok">
                      <CheckCircle2 size={17} aria-hidden="true" /> {note}
                    </span>
                  )}
                </div>
              </>
            )}
        </Panel>
      </div>

      {/* The wallets the account can be reached at, on every network. */}
      <LinkedWallets isGuest={isGuest} />
    </AppPage>
  )
}
