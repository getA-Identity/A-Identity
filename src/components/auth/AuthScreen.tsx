import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, KeyRound, Loader2, Mail, User, Wallet } from 'lucide-react'
import { motion } from 'framer-motion'
import Logo from '../Logo'
import WalletModal from './WalletModal'
import { useAuth } from '../../store/auth'
import { APP_NAME, EASE_OUT_EXPO } from '../../lib/brand'
import ThemeScope from '../ThemeScope'
import { passkeyErrorText, passkeysSupported } from '../../lib/passkey-login'

type AuthScreenProps = {
  mode: 'login' | 'signup'
}

const COPY = {
  login: {
    title: 'Welcome back',
    subtitle: 'Sign in to manage your agents, identities, and settlements.',
    switchText: 'New here?',
    switchCta: 'Claim an Agent ID',
    switchTo: '/signup',
  },
  signup: {
    title: 'Claim your Agent ID',
    subtitle: 'Spin up an agent-ready identity and wallet in seconds.',
    switchText: 'Already onboarded?',
    switchCta: 'Sign in',
    switchTo: '/login',
  },
} as const

/**
 * Sign-in / sign-up. Three real paths: a wallet (SIWE, via a proper EIP-6963 +
 * WalletConnect picker), an emailed magic link (real email auth), and a
 * browse-only guest preview. No fake password.
 */
export default function AuthScreen({ mode }: AuthScreenProps) {
  const copy = COPY[mode]
  const navigate = useNavigate()
  const login = useAuth((s) => s.login)
  const requestMagicLink = useAuth((s) => s.requestMagicLink)
  const loginWithPasskey = useAuth((s) => s.loginWithPasskey)

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [walletOpen, setWalletOpen] = useState(false)
  const [magicBusy, setMagicBusy] = useState(false)
  const [magicSent, setMagicSent] = useState(false)
  const [magicError, setMagicError] = useState<string | null>(null)
  // A passkey signs back in to an account that already exists, so it is offered on sign-in
  // only, and only where the browser can use one.
  const [canPasskey] = useState(() => mode === 'login' && passkeysSupported())
  const [passkeyBusy, setPasskeyBusy] = useState(false)
  const [passkeyError, setPasskeyError] = useState<string | null>(null)

  const onPasskey = async () => {
    setPasskeyBusy(true)
    setPasskeyError(null)
    try {
      await loginWithPasskey()
      navigate('/app')
    } catch (err) {
      setPasskeyError(passkeyErrorText(err, 'Could not sign in with a passkey.'))
    } finally {
      setPasskeyBusy(false)
    }
  }

  const onMagic = async (e: FormEvent) => {
    e.preventDefault()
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
    } finally {
      setMagicBusy(false)
    }
  }

  const onGuest = async () => {
    await login(email.trim() || 'guest@a-identity.xyz', mode === 'signup' ? name : undefined)
    navigate('/app')
  }

  /**
   * The way out. This card is the only surface with no navigation of its own, so
   * before this the only exit was the browser's own back button.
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
  // open, so it gets the key first and this stays out of the way.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !walletOpen) goBack()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [goBack, walletOpen])

  return (
    <ThemeScope as="main" className="grid min-h-screen w-full place-items-center px-5 py-10">
      <WalletModal
        open={walletOpen}
        onClose={() => setWalletOpen(false)}
        onConnected={() => {
          setWalletOpen(false)
          navigate('/app')
        }}
      />

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
        className="w-full max-w-[420px] rounded-3xl bg-card p-8 shadow-[0_24px_64px_rgba(25,40,55,0.10)]"
      >
        <div className="mb-8 flex items-center justify-between gap-3">
          <Link to="/" className="inline-flex items-center gap-2">
            <Logo size={28} />
            <span className="text-lg font-bold tracking-tight text-foreground">{APP_NAME}</span>
          </Link>
          <button
            type="button"
            onClick={goBack}
            aria-label={magicSent ? 'Back to the sign-in form' : 'Go back'}
            title="Back (Esc)"
            className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-foreground/60 transition-colors hover:border-accent/40 hover:text-foreground"
          >
            <ArrowLeft size={14} />
            Back
          </button>
        </div>

        <h1 className="mb-1.5 text-2xl font-bold tracking-tight text-foreground">{copy.title}</h1>
        <p className="mb-7 text-sm text-foreground/60">{copy.subtitle}</p>

        <button
          type="button"
          onClick={() => setWalletOpen(true)}
          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-foreground px-5 py-3.5 text-sm font-semibold text-background transition-transform duration-200 hover:scale-[1.02]"
        >
          <Wallet size={18} />
          Sign in with your wallet
        </button>
        <p className="mt-2 text-center text-[11px] text-foreground/45">
          The real sign-in: proves you own your wallet. No password.
        </p>

        {canPasskey && (
          <>
            <button
              type="button"
              onClick={onPasskey}
              disabled={passkeyBusy}
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-full border border-border px-5 py-3 text-sm font-semibold text-foreground transition-colors duration-200 hover:border-accent/40 disabled:opacity-50"
            >
              {passkeyBusy ? <Loader2 size={18} className="animate-spin" /> : <KeyRound size={18} />}
              {passkeyBusy ? 'Waiting for your passkey' : 'Sign in with a passkey'}
            </button>
            <p className="mt-2 text-center text-[11px] text-foreground/45">
              For an account that already has one. Add a passkey from your profile after signing in.
            </p>
            {passkeyError && (
              <p role="alert" className="mt-2 text-center text-xs text-danger">
                {passkeyError}
              </p>
            )}
          </>
        )}

        <div className="my-5 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wide text-foreground/35">
          <span className="h-px flex-1 bg-foreground/10" /> or with email <span className="h-px flex-1 bg-foreground/10" />
        </div>

        {magicSent ? (
          <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-4 text-center text-sm text-emerald-800 dark:text-emerald-300">
            <div className="font-semibold">Check your inbox ✉️</div>
            <p className="mt-1 text-xs text-emerald-700/80 dark:text-emerald-400/80">
              We sent a one-time sign-in link to {email}. Open it to finish.
            </p>
            <button
              type="button"
              onClick={() => setMagicSent(false)}
              className="mt-2 text-xs font-semibold text-emerald-800 underline"
            >
              Use a different email
            </button>
          </div>
        ) : (
          <form onSubmit={onMagic} className="flex flex-col gap-3.5">
            {mode === 'signup' && (
              <Field
                icon={<User size={18} />}
                type="text"
                placeholder="Full name"
                value={name}
                onChange={setName}
                autoComplete="name"
              />
            )}
            <Field
              icon={<Mail size={18} />}
              type="email"
              placeholder="Email address"
              value={email}
              onChange={setEmail}
              autoComplete="email"
            />
            <button
              type="submit"
              disabled={magicBusy}
              className="mt-2 inline-flex items-center justify-center gap-2 rounded-full bg-accent px-5 py-3.5 text-sm font-semibold text-white transition-transform duration-200 hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50"
            >
              {magicBusy ? 'Sending' : 'Email me a sign-in link'}
              {!magicBusy && <ArrowRight size={18} />}
            </button>
            {magicError && <p className="text-center text-xs text-red-600">{magicError}</p>}
          </form>
        )}

        <p className="mt-4 text-center text-[11px] text-foreground/45">
          No wallet or email?{' '}
          <button type="button" onClick={onGuest} className="font-semibold text-accent hover:underline">
            Continue as guest
          </button>{' '}
          (browse-only)
        </p>

        <p className="mt-6 text-center text-sm text-foreground/60">
          {copy.switchText}{' '}
          <Link to={copy.switchTo} className="font-semibold text-accent hover:underline">
            {copy.switchCta}
          </Link>
        </p>
      </motion.div>
    </ThemeScope>
  )
}

type FieldProps = {
  icon: ReactNode
  type: string
  placeholder: string
  value: string
  onChange: (v: string) => void
  autoComplete?: string
}

function Field({ icon, type, placeholder, value, onChange, autoComplete }: FieldProps) {
  return (
    <label className="flex items-center gap-3 rounded-2xl border border-border bg-background/40 px-4 py-3 transition-colors focus-within:border-accent">
      <span className="text-foreground/40">{icon}</span>
      <input
        type={type}
        placeholder={placeholder}
        value={value}
        autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-foreground/40"
      />
    </label>
  )
}
