/**
 * What a vault has done lately: its Paid, FrozenSet and Withdrawn events, read live with no wallet.
 *
 * Every line under the list names what was actually covered. Arc's RPCs cap a log query at 10,000
 * blocks and some prune, so this reads a bounded recent range and says where it stopped: "no
 * activity" is only ever said of the blocks named next to it (event-history.ts decides the words).
 * Reading further back is a button rather than a loop, so a page left open asks nothing of the RPCs.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, RefreshCw } from 'lucide-react'
import type { Chain } from '../../../lib/chains'
import {
  EVENTS_SHOWN,
  LOG_WINDOW_BLOCKS,
  MAX_WINDOWS,
  WINDOWS_PER_READ,
  covered,
  historyStatement,
  nextWindowTop,
  oneHostRanges,
  type EventHistory,
  type VaultEvent,
} from '../../../lib/arc/event-history'
import { readVaultEvents } from '../../../lib/arc/vault-events'
import { addressUrl, shortAddress, txUrl, utcDateTime } from '../../../lib/arc/vault-read'
import { formatUnitsExact } from '../../../lib/arc/vault-rules'
import { Fold } from '../../site/Fold'
import { Button } from '../../ui/button'
import { Chip, Group, Out } from '../stellar/bits'

function Linked({ href, children, title }: { href: string | null; children: React.ReactNode; title?: string }) {
  if (!href) return <span title={title}>{children}</span>
  return (
    <Out href={href} title={title}>
      {children}
    </Out>
  )
}

/** The event in words. Paid says who sent it: the agent's pay() or the owner's ownerPay(). */
function EventLine({ e, chain, decimals }: { e: VaultEvent; chain: Chain; decimals: number }) {
  const usd = (x: bigint) => `${formatUnitsExact(x, decimals)} USDC`
  const to = (a: string) => (
    <Linked href={addressUrl(chain, a)} title={a}>
      <span className="font-mono text-small">{shortAddress(a)}</span>
    </Linked>
  )
  if (e.kind === 'Paid')
    return (
      <>
        <Chip tone="accent">Paid</Chip> {usd(e.amount)} to {to(e.to)}, {e.byOwner ? 'by the owner' : 'by the agent'}
      </>
    )
  if (e.kind === 'Withdrawn')
    return (
      <>
        <Chip tone="muted">Withdrawn</Chip> {usd(e.amount)} to {to(e.to)}, by the owner
      </>
    )
  return e.frozen ? (
    <>
      <Chip tone="danger">Frozen</Chip> by the owner
    </>
  ) : (
    <>
      <Chip tone="ok">Unfrozen</Chip> by the owner
    </>
  )
}

export default function VaultEvents({
  chain,
  vault,
  decimals,
  refreshKey,
}: {
  chain: Chain
  vault: string
  decimals: number
  /** A change reads again from the newest block: a write of this page settled. */
  refreshKey: number
}) {
  const [history, setHistory] = useState<EventHistory | null>(null)
  const [reading, setReading] = useState(false)
  const run = useRef(0)

  const start = useCallback(
    (older?: EventHistory) => {
      const id = ++run.current
      const stale = () => run.current !== id
      setReading(true)
      void readVaultEvents(chain, vault, { older, aborted: stale, onProgress: (h) => !stale() && setHistory(h) }).then((h) => {
        if (stale()) return
        setHistory(h)
        setReading(false)
      })
    },
    [chain, vault],
  )

  useEffect(() => {
    start()
    return () => {
      run.current += 1
    }
  }, [start, refreshKey])

  const range = history ? covered(history) : null
  const statement = history ? historyStatement(history) : null
  const more = history ? nextWindowTop(history) : null
  const listed = history?.events.slice(0, EVENTS_SHOWN) ?? []
  const when = (block: bigint) => {
    const t = history?.times[block.toString()]
    return t === undefined ? null : utcDateTime(t)
  }
  const fromTime = range ? when(range.from) : null
  const toTime = range ? when(range.to) : null
  const windowsRead = history?.windows.length ?? 0

  // The same statement in plain words. The exact one, with the blocks and the hosts, opens at the foot.
  const count = history?.events.length ?? 0
  const during = fromTime && toTime ? `from ${fromTime} to ${toTime}` : 'in the stretch of time this page read'
  const claim = !range
    ? "The network did not answer, so this says nothing about the vault's activity."
    : count === 0
      ? `No payment, withdrawal or freeze ${during}.`
      : `${count} ${count === 1 ? 'payment, withdrawal or freeze' : 'payments, withdrawals and freezes'} ${during}.`
  const limits = [
    range && history?.failed && 'The network stopped answering, so the read ended there.',
    range && range.from > 0n && 'Anything before that was not read, so this says nothing about it.',
    range && history && oneHostRanges(history).length > 0 && 'Part of it was answered by one network computer only, so what is missing there proves less.',
    history && history.dropped > 0 && `${history.dropped} ${history.dropped === 1 ? 'entry' : 'entries'} could not be read and ${history.dropped === 1 ? 'is' : 'are'} not listed.`,
  ].filter((l): l is string => typeof l === 'string')

  return (
    <Group title="Recent activity">
      <div aria-live="polite">
        {statement ? (
          <p className="text-body font-medium">{claim}</p>
        ) : (
          <p className="flex items-center gap-2 text-body text-foreground/75">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Reading what this vault did...
          </p>
        )}
      </div>

      {listed.length > 0 && (
        <ol className="mt-5 divide-y divide-foreground/10 border-t border-foreground/10">
          {listed.map((e) => (
            <li key={`${e.txHash}:${e.logIndex}`} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3.5 text-body">
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <EventLine e={e} chain={chain} decimals={decimals} />
              </span>
              <span className="flex flex-wrap items-center gap-3 text-small tabular-nums text-foreground/75">
                <span>
                  {when(e.block) ?? 'time not read'}
                </span>
                <Linked href={txUrl(chain, e.txHash)} title={e.txHash}>
                  See the receipt
                </Linked>
              </span>
            </li>
          ))}
        </ol>
      )}
      {history && history.events.length > listed.length && (
        <p className="mt-2 text-small text-foreground/75">
          The newest {listed.length} of {history.events.length} are listed here. The public record has the rest.
        </p>
      )}

      {limits.length > 0 && (
        <ul className="mt-4 max-w-[75ch] space-y-1 text-small text-foreground/75">
          {limits.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Button variant="secondary" className="max-w-full whitespace-normal text-left" onClick={() => start()} disabled={reading}>
          {reading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}
          {reading ? `Reading, ${windowsRead} ${windowsRead === 1 ? 'part' : 'parts'} done...` : 'Read again'}
        </Button>
        {history && more !== null && (
          <Button variant="ghost" className="max-w-full whitespace-normal text-left" onClick={() => start(history)} disabled={reading}>
            Read further back
          </Button>
        )}
        {history && more === null && windowsRead >= MAX_WINDOWS && (
          <span className="text-small text-foreground/75">This page reads no further back than this.</span>
        )}
        <Linked href={addressUrl(chain, vault)}>
          <span className="text-small">Full history on the public record</span>
        </Linked>
      </div>

      {statement && (
        <div data-dev className="mt-6 border-t border-border">
          <Fold size="sm" title="Exactly what was read" className="-mb-3 border-b-0">
            <p>{statement.claim}</p>
            <ul className="mt-2 space-y-1">
              {statement.limits.map((l) => (
                <li key={l} className="break-words">
                  {l}
                </li>
              ))}
              <li>
                One step further back reads {(LOG_WINDOW_BLOCKS * BigInt(WINDOWS_PER_READ)).toLocaleString('en-US')} blocks.
              </li>
            </ul>
          </Fold>
        </div>
      )}
    </Group>
  )
}
