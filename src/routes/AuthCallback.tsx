import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../store/auth'
import Door from '../components/auth/Door'
import { Button } from '../components/ui/button'

/** How long the gate shows its yes before the console opens. */
const BEAT = 700

type Step = 'looking' | 'ok' | { error: string }

/** The three things this page can say, each with a way on. */
export function CallbackDoor({ step }: { step: Step }) {
  if (step === 'looking' || step === 'ok') {
    const ok = step === 'ok'
    return (
      <Door state={ok ? 'ok' : 'looking'} words={ok ? 'Come in' : 'Reading your link'}>
        <div role="status">
          <h1 className="text-[clamp(1.875rem,1.6rem+1vw,2.375rem)] font-semibold leading-[1.06] tracking-[-0.03em]">{ok ? 'You are signed in' : 'Signing you in'}</h1>
          <p className="mt-3 text-[17px] leading-relaxed text-foreground/75">{ok ? 'Opening your console.' : 'We are checking the link from your email. It takes a moment.'}</p>
        </div>
        <Button asChild size="lg" variant={ok ? 'default' : 'secondary'} className="mt-7">
          <Link to={ok ? '/app' : '/login'}>{ok ? 'Open the console' : 'Back to sign in'}</Link>
        </Button>
      </Door>
    )
  }
  return (
    <Door state="error" words="That did not work">
      <div role="alert">
        <h1 className="text-[clamp(1.875rem,1.6rem+1vw,2.375rem)] font-semibold leading-[1.06] tracking-[-0.03em]">This link did not work</h1>
        <p className="mt-3 text-[17px] leading-relaxed text-foreground/80">{step.error}</p>
        <p className="mt-2 text-[17px] leading-relaxed text-foreground/80">Ask for a new link, or sign in with a wallet.</p>
      </div>
      <Button asChild size="lg" className="mt-7">
        <Link to="/login">Back to sign in</Link>
      </Button>
    </Door>
  )
}

/** Lands here from an emailed magic link (?token=...), verifies it, and signs in. */
export default function AuthCallback() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const loginWithMagicToken = useAuth((s) => s.loginWithMagicToken)
  const [step, setStep] = useState<Step>('looking')
  const ran = useRef(false)

  useEffect(() => {
    if (ran.current) return
    ran.current = true
    const token = params.get('token')
    if (!token) {
      setStep({ error: 'This sign-in link is missing its token.' })
      return
    }
    loginWithMagicToken(token)
      .then(() => setStep('ok'))
      .catch((e) => setStep({ error: e instanceof Error ? e.message : 'Sign-in failed.' }))
  }, [params, loginWithMagicToken])

  useEffect(() => {
    if (step !== 'ok') return
    const t = window.setTimeout(() => navigate('/app', { replace: true }), BEAT)
    return () => window.clearTimeout(t)
  }, [step, navigate])

  return <CallbackDoor step={step} />
}
