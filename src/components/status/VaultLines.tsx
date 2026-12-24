import { Link } from 'react-router-dom'
import { Chip, linkClass } from '../proof/parts'
import { networkName } from '../proof/words'
import { type Chain } from '../../lib/chains'
import { LOADING, type Passkey, type Read } from '../../lib/status'
import { STATUS_WORDS } from '../../lib/status-words'
import { Answer, StatusLine, StatusList } from './StatusLine'

/**
 * Setting up a vault on Stellar, one line for each network. Real money and test money are
 * marked on the line itself, and "every step is ready" is said only when our service said so
 * in this read: a step that lacks what it needs answers prepared, which sends nothing.
 */
const W = STATUS_WORDS.vault

export default function VaultLines({ networks, reads }: { networks: readonly Chain[]; reads: Record<string, Read<Passkey>> }) {
  return (
    <>
      <StatusList label={W.title}>
        {networks.map((c, i) => {
          const read = reads[c.caip2] ?? LOADING
          const p = read.state === 'ok' ? read.data : null
          return (
            <StatusLine
              key={c.caip2}
              i={i}
              name={
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span data-names>{networkName(c.name)}</span>
                  <Chip tone={c.testnet ? 'warn' : 'ok'}>{c.testnet ? 'test money' : 'real money'}</Chip>
                </span>
              }
              read={read}
              answer={
                <Answer read={read}>
                  <Chip tone={p?.served ? 'ok' : 'warn'}>{p?.served ? 'open' : 'not open'}</Chip>
                  <Chip tone={p?.readiness?.allSteps ? 'ok' : 'warn'}>{p?.readiness?.allSteps ? 'every step is ready' : 'some steps are not ready'}</Chip>
                </Answer>
              }
            >
              {p && !p.readiness?.allSteps && W.prepared}
            </StatusLine>
          )
        })}
      </StatusList>
      <p className="mt-6 text-body">
        <Link to="/stellar/readiness" className={linkClass}>
          {W.ready}
        </Link>
      </p>
    </>
  )
}
