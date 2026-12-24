import { Chip } from '../proof/parts'
import { ago } from '../../lib/format'
import { stamp, type Guardrail, type Health, type Read } from '../../lib/status'
import { LIMITS_SAY, STATUS_WORDS } from '../../lib/status-words'
import { Answer, StatusLine, StatusList } from './StatusLine'

/**
 * Our service itself: does it answer, since when has it been running, and do its limits hold.
 * "Not holding" is an answer of the self-check and is shown as one; only a read that got no
 * answer about the limits says "could not be read".
 */
const W = STATUS_WORDS.service

export default function ServiceLines({ health, guardrail }: { health: Read<Health>; guardrail: Read<Guardrail> }) {
  const h = health.state === 'ok' ? health.data : null
  const g = guardrail.state === 'ok' ? guardrail.data : null
  return (
    <StatusList label={W.title}>
      <StatusLine
        name={W.answering}
        read={health}
        answer={
          <Answer read={health}>
            {h?.status === 'ok' ? <Chip tone="ok">answering</Chip> : <Chip tone="warn">answered, but not with "ok"</Chip>}
          </Answer>
        }
      >
        {h?.startedAt ? (
          <>
            Running since {ago(h.startedAt)} ({stamp(h.startedAt)}). {W.since}
          </>
        ) : h ? (
          'It did not say since when it has been running.'
        ) : health.state === 'failed' ? (
          'It may be waking up, which can take up to a minute. Read again in a moment.'
        ) : null}
      </StatusLine>
      <StatusLine
        i={1}
        name={W.limits}
        read={guardrail}
        answer={<Answer read={guardrail}>{g?.enforcing ? <Chip tone="ok">holding</Chip> : <Chip tone="danger">not holding</Chip>}</Answer>}
      >
        {g ? (g.enforcing ? LIMITS_SAY.holding : LIMITS_SAY.down) : guardrail.state === 'failed' ? LIMITS_SAY.unread : null}
      </StatusLine>
    </StatusList>
  )
}
