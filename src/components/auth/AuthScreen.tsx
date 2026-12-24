import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, CircleAlert, Wallet } from 'lucide-react'
import { type GateState } from '../site/Gate'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import Door from './Door'
import WalletModal from './WalletModal'
import { useAuth } from '../../store/auth'

/**
 * The one sign-in screen, for new and returning people alike. Three real paths: a wallet (SIWE,
 * via a proper EIP-6963 + WalletConnect picker), an emailed magic link (real email auth), and a
 * browse-only guest preview. No fake password.
 *
 * The gate beside the form shows where the sign-in really is: it asks who is there, it looks
 * while a wallet or a link is being waited for, and it opens when the session exists.
 */
const linkClass =
  'rounded-sm font-medium text-accent underline underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'

/** The one-time link is on its way, and the rest happens in the person's own inbox. */
export function CheckInbox({ email, onOther }: { email: string; onOther: () => void }) {
  return (
    <div role="status" className="rounded-card bg-row p-5 text-body">
      <p className="font-semibold">Check your inbox</p>
      <p className="mt-1 text-foreground/80 [overflow-wrap:anywhere]">We sent a one-time sign-in link to {email}. Open it to finish.</p>
      <button type="button" onClick={onOther} className={`${linkClass} mt-2 min-h-11`}>
        Use a different email
      </button>
    </div>
  )
}

export default function AuthScreen() {
  const navigate = useNavigate()
  const login = useAuth((s) => s.login)
  const requestMagicLink = useAuth((s) => s.requestMagicLink)

  const [email, setEmail] = useState('')
  const [walletOpen, setWalletOpen] = useState(false)
  const [magicBusy, setMagicBusy] = useState(false)
  const [magicSent, setMagicSent] = useState(false)
  const [magicError, setMagicError] = useState<string | null>(null)
  /** The server was asked for a link and said no, which is not the same as an empty field. */
  const [refused, setRefused] = useState(false)

  const onMagic = async (e: FormEvent) => {
    e.preventDefault()
    setRefused(false)
    if (!email.trim()) {
      setMagicError('Enter your email.')
      return
    }
    setMagicBusy(true)
    setMagicError(null)
    try {
      await requestMagicLink(email.trim())
      setMagicSent(true)
    } catch (err) {
      setMagicError(err instanceof Error ? err.message : 'Could not send the link.')
      setRefused(true)
    } finally {
      setMagicBusy(false)
    }
  }

  const onGuest = async () => {
    await login(email.trim() || 'guest@a-identity.xyz')
    navigate('/app')
  }

  /**
   * The way out. This page has no menu, so before this the only exit was the browser's own back
   * button.
   *
   * One step at a time: the "check your inbox" confirmation returns to the form
   * (a mistyped address is one click from being fixed) and only then does back
   * leave the page. Leaving means the previous entry when there is one, and the
   * homepage when there is not: react-router stamps its position on
   * history.state.idx, and idx 0 means this URL was opened cold, so navigate(-1)
   * would walk out of the site entirely.
   */
  const goBack = useCallback(() => {
    if (magicSent) {
      setMagicSent(false)
      return
    }
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0
    if (idx > 0) navigate(-1)
    else navigate('/')
  }, [magicSent, navigate])

  // Escape does what the back control does. The wallet picker is on top when it is
  // open, so it gets the key first and this stays out of the way. The same goes for the
  // feedback dialog: Escape there closes the dialog and must not leave the page as well.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('[role="dialog"]')) return
      if (e.key === 'Escape' && !walletOpen) goBack()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [goBack, walletOpen])

  const [state, words]: [GateState, string] = walletOpen
    ? ['looking', 'Waiting for your wallet']
    : magicBusy
      ? ['looking', 'Sending the link']
      : magicSent
        ? ['looking', 'Waiting for your click']
        : refused
          ? ['error', 'That did not work']
          : ['idle', 'Who goes there?']

  return (
    <Door
      state={state}
      words={words}
      corner={
        <Button type="button" variant="secondary" onClick={goBack} aria-label={magicSent ? 'Back to the sign-in form' : 'Go back'} title="Back (Esc)">
          <ArrowLeft size={17} aria-hidden="true" />
          {/* On the smallest phones the logo and the colour button leave room for the arrow only. */}
          <span className="max-[359px]:sr-only">Back</span>
        </Button>
      }
      overlay={
        <WalletModal
          open={walletOpen}
          onClose={() => setWalletOpen(false)}
          onConnected={() => {
            setWalletOpen(false)
            navigate('/app')
          }}
        />
      }
      floor={
        <p>
          What we keep about an account is on the{' '}
          <Link to="/privacy" className="rounded-sm underline underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
            privacy page
          </Link>
          .
        </p>
      }
    >
      <h1 className="door-title font-semibold [text-wrap:balance]">Sign in or get started</h1>
      <p className="mt-3 text-body text-foreground/75">Inside are your agents, the limits you set for them, and every check with its receipt. New here or coming back, it is the same step.</p>

      <Button type="button" size="lg" onClick={() => setWalletOpen(true)} className="mt-7 w-full">
        <Wallet size={19} aria-hidden="true" />
        Sign in with your wallet
      </Button>
      <p className="mt-3 text-small leading-snug text-foreground/75">You sign one message to prove the wallet is yours. No payment, no fee, no password.</p>

      <div className="mt-6 border-t border-border pt-5">
        {magicSent ? (
          <CheckInbox email={email} onOther={() => setMagicSent(false)} />
        ) : (
          <form onSubmit={onMagic}>
            <label htmlFor="sign-in-email" className="text-body font-medium">
              Or get a link by email
            </label>
            <Input
              id="sign-in-email"
              type="email"
              value={email}
              autoComplete="email"
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={magicError ? true : undefined}
              aria-describedby={magicError ? 'sign-in-error' : 'sign-in-note'}
              className="mt-2.5"
            />
            {magicError && (
              <p id="sign-in-error" role="alert" className="mt-2 flex items-start gap-2 text-small font-medium leading-snug text-danger">
                <CircleAlert size={17} aria-hidden="true" className="mt-px shrink-0" />
                {magicError}
              </p>
            )}
            <Button type="submit" size="lg" variant="inverse" disabled={magicBusy} aria-busy={magicBusy} className="mt-3 w-full">
              {magicBusy ? 'Sending' : 'Email me a sign-in link'}
            </Button>
            <p id="sign-in-note" className="mt-3 text-small leading-snug text-foreground/75">
              The link works once. Opening it signs you in.
            </p>
          </form>
        )}
      </div>

      <p className="mt-5 border-t border-border pt-3 text-small text-foreground/75">
        Just looking?{' '}
        <button type="button" onClick={onGuest} className={`${linkClass} min-h-11`}>
          Continue as guest
        </button>{' '}
        (browse only)
      </p>
    </Door>
  )
}
