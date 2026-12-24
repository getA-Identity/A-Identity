import { useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { apiFetch, explainError, readJson } from '../../../lib/api'
import { authHeaders } from '../../../store/auth'
import { invalidatePlatformAgents } from '../../../lib/platformAgents'
import { BACKEND_UNREACHABLE } from '../../../lib/mcpBase'
import AgentAvatar from '../../AgentAvatar'
import { type OwlVerdict } from '../../brand/OwlMark'
import { Button } from '../../ui/button'
import { DisplayHeading } from '../../ui/display'
import { Panel } from '../../ui/panel'
import PictureDrop from './PictureDrop'
import { LOGO_PX, logoErrorText, resizeLogoToDataUrl } from './logo-image'

/**
 * The agent's profile image, changed after registration: replace it, or take it off.
 *
 * It uses the same browser-side resize the wizard uses, so the original file never leaves the
 * machine, and it reports only what the server confirmed: the preview does not change until the
 * answer says the image is stored.
 *
 * The preview is the real AgentAvatar with the KYA verdict passed in, so the owl stands on the
 * uploaded logo here exactly as it does everywhere else. A picture is not allowed to cover a
 * risk signal, and this is the screen where someone would try.
 */
export default function AvatarCard({
  agentId,
  name,
  category,
  logoUrl,
  verdict,
  onChanged,
}: {
  agentId: string
  /** For the letter the agent shows when it has no image. */
  name?: string
  category?: string
  /** The stored image, or null/undefined when the agent still shows its letter. */
  logoUrl?: string | null
  /** The agent's KYA standing, so the preview carries the same owl the console does. */
  verdict?: OwlVerdict
  /** Called after the server confirmed a change, so the page can re-read the agent. */
  onChanged?: () => void
}) {
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const hasLogo = Boolean(logoUrl)

  /** One write for both directions: a data URL sets it, null removes it. */
  const send = async (next: string | null) => {
    setBusy(next === null ? 'remove' : 'save')
    setError(null)
    setNote(null)
    try {
      const res = await apiFetch('/api/agents/logo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId, logoUrl: next }),
        onWaking: () => setNote('Our server is waking up...'),
      })
      const data = await readJson<{ logo?: string; note?: string; error?: string }>(res)
      if (!res.ok) {
        setNote(null)
        setError(explainError(res.status, data.error))
        return
      }
      // The list every screen reads carries logoUrl, so the new picture has to invalidate it.
      invalidatePlatformAgents()
      setNote(data.note ?? 'Saved.')
      onChanged?.()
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

  return (
    <Panel className="rise flex flex-col [--i:1]">
      <DisplayHeading size="title" as="h2">
        Profile image
      </DisplayHeading>
      <p className="mt-2 text-body text-foreground/80">
        Shown wherever this agent appears: your console, its public profile and the marketplace. The owl that shows its state always stays on top of it.
      </p>

      <div className="mt-6">
        <PictureDrop
          preview={<AgentAvatar seed={agentId} name={name} category={category} size={84} verdict={verdict} src={logoUrl} />}
          title={busy === 'save' ? 'Uploading...' : hasLogo ? 'Replace the image' : 'Upload an image'}
          help={`Press here or drop a file. Square works best; it is resized to ${LOGO_PX}px in your browser, so the original never leaves this machine.`}
          busy={busy !== null}
          onFile={onPick}
        />
      </div>

      <div className="mt-2 flex min-h-11 flex-wrap items-center gap-x-5 text-small" aria-live="polite">
        {hasLogo ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => send(null)} disabled={busy !== null} className="-ml-3">
            {busy === 'remove' ? 'Removing...' : 'Remove the image'}
          </Button>
        ) : (
          !note && !error && <span className="text-foreground/75">No image uploaded. The first letter of its name is shown instead.</span>
        )}
        {error && <span className="font-medium text-danger">{error}</span>}
        {!error && note && (
          <span className="inline-flex items-center gap-2 font-medium text-ok">
            <CheckCircle2 size={17} aria-hidden="true" /> {note}
          </span>
        )}
      </div>
    </Panel>
  )
}
