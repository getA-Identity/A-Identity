import { type PreviewVerdict, type RecordRead } from '../../lib/trust-preview'
import { type GateState } from '../site/Gate'

/**
 * The preview verdict of lib/trust-preview.ts in the words of the free check. The code (ALLOW,
 * WARN, DENY) is for machines; a person reads one of these. An agent we hold no record of is
 * not "careful", it is new to us, and that is what the gate says.
 */
export type Answer = { state: GateState; words: string; tone: string }

export function answerOf(verdict: PreviewVerdict | null, read: RecordRead): Answer {
  // First, because an address we gave up is a no even when its record could not be read.
  if (verdict === 'DENY') return { state: 'stop', words: "Don't pay", tone: 'text-danger' }
  if (read === 'unreadable' || read === 'not-reached') return { state: 'error', words: 'Could not check', tone: 'text-foreground/75' }
  if (verdict === 'ALLOW') return { state: 'ok', words: 'OK to pay', tone: 'text-ok' }
  if (read === 'no-record') return { state: 'unknown', words: 'Not enough history yet', tone: 'text-foreground' }
  if (verdict === 'WARN') return { state: 'careful', words: 'Be careful', tone: 'text-warn' }
  return { state: 'unknown', words: 'Could not check', tone: 'text-foreground' }
}
