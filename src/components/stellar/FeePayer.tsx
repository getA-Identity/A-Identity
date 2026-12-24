import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { readFeePayer, type FeePayerNamed, type FeePayerRead } from '../../lib/stellar/passkey-api'
import type { PasskeyNetwork } from '../../lib/stellar/passkey'
import { AddressLink, WELL } from './bits'

/**
 * Who paid the network fee for one transaction, read off the ledger (D3.5).
 *
 * A passkey smart account is a contract and cannot pay a Stellar fee at all, so "you paid
 * nothing" is true by construction; what deserves showing is WHO paid. For a relayed owner
 * call that is the fee-bump's outer source, an account of OpenZeppelin Channels, our
 * relayer; for the vault deploy and the agent's pay() it is our operator account. Both are
 * read from the transaction, never assumed from the path, and the read retries for a few
 * seconds because a hash exists slightly before its ledger does.
 */
const WAITS_MS = [0, 2500, 3500, 5000]

export default function FeePayer({ net, hash, named }: { net: PasskeyNetwork; hash: string; named?: FeePayerNamed | null }) {
  const [read, setRead] = useState<FeePayerRead | null>(null)
  const [gaveUp, setGaveUp] = useState(false)

  useEffect(() => {
    let alive = true
    void (async () => {
      for (const wait of WAITS_MS) {
        if (wait) await new Promise((r) => setTimeout(r, wait))
        if (!alive) return
        const r = await readFeePayer(net, hash)
        if (!alive) return
        setRead(r)
        if (r.state !== 'not-yet') return
      }
      if (alive) setGaveUp(true)
    })()
    return () => {
      alive = false
    }
  }, [net, hash])

  const who = (w: 'operator' | 'relayer') => (w === 'operator' ? 'A-Identity' : 'OpenZeppelin Channels, a payment service')

  if (read?.state === 'found') {
    const xlm = read.feeChargedStroops ? Number(read.feeChargedStroops) / 1e7 : null
    return (
      <div className={`grid gap-1.5 ${WELL}`}>
        <AddressLink net={net} value={read.feeAccount} label="Who paid the network fee" note={`${who(read.who)}, read from the public record`} />
        <p className="text-small text-foreground/80">
          You paid nothing. An account like yours cannot pay a fee on Stellar, so someone else always does.
        </p>
        <p data-dev className="text-small text-foreground/75">
          For developers: {xlm !== null ? `the fee was ${xlm} XLM. ` : ''}Your smart account paid 0 XLM.
          {read.feeBump ? ' This was a fee-bump: the inner transaction ran under another account, and the outer one paid.' : ''}
        </p>
      </div>
    )
  }
  if (named) {
    return (
      <div className={`grid gap-1.5 ${WELL}`}>
        <AddressLink net={net} value={named.account} label="Who paid the network fee" note={`${who(named.who)}, as our server reported it`} />
        <p className="text-small text-foreground/80">
          You paid nothing.{' '}
          {read?.state === 'not-yet' ? 'The public record does not show it yet.' : read?.state === 'unavailable' ? `The public record could not be read: ${read.reason}` : null}
        </p>
      </div>
    )
  }
  if (gaveUp) {
    return <p className="text-small text-foreground/75">The public record does not show this yet, so we cannot say who paid the fee. It was not you.</p>
  }
  if (!read || read.state === 'not-yet') {
    return (
      <p className="inline-flex items-center gap-2 text-small text-foreground/75">
        <Loader2 size={12} className="animate-spin" /> Reading who paid the network fee...
      </p>
    )
  }
  return <p className="text-small text-foreground/75">We could not read who paid the fee right now ({read.reason}). It was not you.</p>
}
