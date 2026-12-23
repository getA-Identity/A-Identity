import { SPLIT_RAILS, type NetworkSplit, type SplitCell, type SplitSide } from '../../lib/settlement-networks'
import { OutLink } from '../proof/parts'
import { Tag } from '../site/Tag'
import { int, usdFixed } from './format'

/**
 * The Circle Gateway and EIP-3009 facilitator logs split by network, as one compact table.
 *
 * Each row is one network from the registry, Arc Mainnet first, and each rail keeps its own two
 * columns, so a reader can see where every external payment settled without one log's payments
 * being added to the other's.
 *
 * Rendered only when the backend sent a split (see readNetworkSplit). A log the backend
 * could not read prints "not read" in its columns, never a zero it did not count.
 */

const SPLIT_JSON = 'https://a-identity.xyz/api/proof/rails'

function SideCell({ side, readable, divider }: { side: SplitSide | undefined; readable: boolean; divider: boolean }) {
  const base = `px-3 py-3 text-right align-top tabular-nums${divider ? ' border-l border-foreground/15' : ''}`
  if (!readable) return <td className={`${base} text-foreground/75`}>not read</td>
  if (!side || side.count === null) return <td className={`${base} text-foreground/75`}>-</td>
  if (side.count === 0) return <td className={`${base} text-foreground/75`}>0</td>
  return (
    <td className={base}>
      <span className="block font-semibold text-foreground">{int(side.count)}</span>
      {side.usd !== null && <span className="block text-sm text-foreground/75">{usdFixed(side.usd, 4)}</span>}
    </td>
  )
}

function RailCells({ cell, readable }: { cell: SplitCell | null; readable: boolean }) {
  return (
    <>
      <SideCell side={cell?.internal} readable={readable} divider />
      <SideCell side={cell?.external} readable={readable} divider={false} />
    </>
  )
}

export function NetworkSplitTable({ split }: { split: NetworkSplit }) {
  const unread = SPLIT_RAILS.filter((rail) => !split.logs[rail].readable)
  const readAt = split.asOf && Number.isFinite(Date.parse(split.asOf)) ? new Date(split.asOf) : null
  return (
    <div>
      <p>
        The Circle Gateway and EIP-3009 facilitator logs, split by the network each payment settled on.
        Internal is a payment from one of our own buyer wallets and external one from a wallet we do not control:
        a payer is internal when it is on either rail&apos;s published list of our own wallets.
        /api/arc/season starts from the same list and also reads as internal the other wallets of ours its
        own basis names, so for such a wallet the two can differ. Each rail keeps its own columns and is
        never added to the other.
      </p>

      {split.rows.length === 0 ? (
        <p className="mt-4">
          Neither log holds a settled payment yet, so there is no network to list.
        </p>
      ) : (
        <div className="proof-scroll mt-5" tabIndex={0} role="region" aria-label="Payments by network and log">
          <table className="w-full min-w-[34rem] text-left text-[15px] leading-snug">
            <caption className="sr-only">Circle Gateway and our facilitator, by network</caption>
            <thead className="border-b border-foreground/15 text-foreground/75">
              <tr>
                <th scope="col" rowSpan={2} className="py-2 pr-3 align-bottom font-medium">
                  Network
                </th>
                {SPLIT_RAILS.map((rail) => (
                  <th
                    key={rail}
                    scope="colgroup"
                    colSpan={2}
                    className="border-l border-foreground/15 px-3 pb-1 pt-2 text-center font-medium"
                  >
                    {split.logs[rail].label}
                  </th>
                ))}
              </tr>
              <tr>
                {SPLIT_RAILS.map((rail) => (
                  <RailHeads key={rail} />
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-foreground/15">
              {split.rows.map((row) => (
                <tr key={row.caip2 || 'not-recorded'}>
                  <th scope="row" className="py-3 pr-3 align-top font-normal">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-foreground">{row.name}</span>
                      {row.testnet && <Tag tone="careful">testnet</Tag>}
                      {row.chain === null && <Tag>not in the registry</Tag>}
                    </span>
                    {row.caip2 && row.caip2 !== row.name && (
                      <span className="mt-0.5 block font-mono text-[13px] text-foreground/75">{row.caip2}</span>
                    )}
                  </th>
                  {SPLIT_RAILS.map((rail) => (
                    <RailCells key={rail} cell={row.byRail[rail]} readable={split.logs[rail].readable} />
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-foreground/25">
              <tr>
                <th scope="row" className="py-3 pr-3 align-top font-semibold text-foreground">
                  All networks
                </th>
                {SPLIT_RAILS.map((rail) => (
                  <RailCells key={rail} cell={split.totals[rail]} readable={split.logs[rail].readable} />
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {unread.map((rail) => (
        <p key={rail} className="mt-3 text-[15px] text-warn">
          The {split.logs[rail].label} log did not answer on this read, so its columns say not read rather than zero.
        </p>
      ))}
      <p className="mt-4 text-[15px]">
        {readAt ? `Counted from both logs at ${readAt.toLocaleTimeString('en-US')}, ` : 'Counted from both logs, '}
        each over the rows its log retains. The same split as JSON:{' '}
        <OutLink href={SPLIT_JSON}>/api/proof/rails</OutLink>
      </p>
    </div>
  )
}

function RailHeads() {
  return (
    <>
      <th scope="col" className="border-l border-foreground/15 px-3 pb-2 pt-1 text-right font-medium">
        Internal
      </th>
      <th scope="col" className="px-3 pb-2 pt-1 text-right font-medium">
        External
      </th>
    </>
  )
}
