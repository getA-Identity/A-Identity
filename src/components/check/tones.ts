import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react'
import { type GateState } from '../site/Gate'

/** How the four kinds of sentence in an answer look. The icon and its name carry it, not the colour. */
export type Tone = 'good' | 'warn' | 'bad' | 'neutral'

export const TONE_ICON: Record<Tone, { Icon: typeof Info; cls: string; label: string }> = {
  good: { Icon: CheckCircle2, cls: 'text-ok', label: 'Good sign' },
  warn: { Icon: AlertTriangle, cls: 'text-warn', label: 'Warning' },
  bad: { Icon: XCircle, cls: 'text-danger', label: 'Problem' },
  neutral: { Icon: Info, cls: 'text-foreground/70', label: 'Note' },
}

/** The four verdicts of the free checks, in the order they are explained. */
export type Verdict = 'safe' | 'careful' | 'dont_pay' | 'unknown'
export const VERDICTS: readonly Verdict[] = ['safe', 'careful', 'dont_pay', 'unknown']
export const GATE_OF: Record<Verdict, GateState> = { safe: 'ok', careful: 'careful', dont_pay: 'stop', unknown: 'unknown' }

/** The colour of the big words under the gate. */
export const WORDS_OF: Record<GateState, string> = {
  idle: 'text-foreground',
  looking: 'text-foreground',
  ok: 'text-ok',
  careful: 'text-warn',
  stop: 'text-danger',
  unknown: 'text-foreground',
  error: 'text-foreground',
}
