import { ArrowUpRight, CheckCircle2 } from 'lucide-react'
import { formatUsd, formatUsdc, txUrl } from '../../lib/algorand/x402pay'
import { ago } from '../../lib/format'
import { cn } from '../../lib/utils'
import type { Bought } from './bought'
import { day, n, plural } from './format'
import { AccountLink, TxLink } from './Receipt'

/** The detailed report: who created the address, its biggest payers, its last payments, the receipt. */
export default function ReportView({ bought, className }: { bought: Bought; className?: string }) {
  const { report, tx, amountUsd } = bought
  const d = report.details
  const created = d.createdAt ? day(d.createdAt) : null
  const sampled = report.facts?.payers?.sampled
  return (
    <section aria-label="Detailed report" className={cn('mt-6 overflow-hidden rounded-[28px] bg-card pb-3 print:break-inside-avoid', className)}>
      <div className="px-6 pb-2 pt-7 sm:px-9">
        <h3 className="text-[clamp(1.375rem,1.2rem+0.6vw,1.75rem)] font-semibold leading-tight tracking-[-0.024em]">Detailed report</h3>
        {report.address && <p className="mt-2 break-all font-mono text-sm text-foreground/75">{report.address}</p>}
        {d.createdBy && (
          <p className="mt-3 text-[17px] text-foreground/85">
            Created by <AccountLink address={d.createdBy} />
            {created ? ` on ${created}` : ''}
          </p>
        )}
      </div>

      <div className="px-6 py-5 sm:px-9">
        <h4 className="text-[17px] font-semibold text-foreground">Biggest payers</h4>
        {d.topPayers.length === 0 ? (
          <p className="mt-2 text-[15px] text-foreground/75">No USDC payments found.</p>
        ) : (
          <>
            <div className="mt-2 overflow-x-auto print:overflow-visible">
              <table className="w-full text-left text-[15px]">
                <thead className="border-b border-foreground/15 text-sm text-foreground/75">
                  <tr>
                    <th scope="col" className="px-2.5 py-2 font-medium first:pl-0 last:pr-0 sm:px-3">Payer</th>
                    <th scope="col" className="px-2.5 py-2 text-right font-medium first:pl-0 last:pr-0 sm:px-3">Payments</th>
                    <th scope="col" className="px-2.5 py-2 text-right font-medium first:pl-0 last:pr-0 sm:px-3">USDC</th>
                    <th scope="col" className="px-2.5 py-2 text-right font-medium first:pl-0 last:pr-0 sm:px-3">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-foreground/15">
                  {d.topPayers.map((p) => (
                    <tr key={p.address} className="align-top">
                      <td className="px-2.5 py-3 first:pl-0 last:pr-0 sm:px-3">
                        <AccountLink address={p.address} />
                        {p.linked && (
                          <span className="mt-1 block w-fit rounded-full bg-warn/10 px-2.5 py-0.5 text-[13px] font-medium leading-snug text-warn">
                            linked to this address
                          </span>
                        )}
                      </td>
                      <td className="px-2.5 py-2.5 text-right tabular-nums text-foreground/85 last:pr-0 sm:px-3">{n(p.payments)}</td>
                      <td className="px-2.5 py-2.5 text-right tabular-nums text-foreground/85 last:pr-0 sm:px-3">{formatUsdc(p.usdc)}</td>
                      <td className="px-2.5 py-2.5 text-right tabular-nums text-foreground/85 last:pr-0 sm:px-3">
                        {p.share > 0 && p.share < 0.005 ? '<1%' : `${Math.round(p.share * 100)}%`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-[15px] text-foreground/75">
              Share of the {formatUsdc(d.totalUsdcSampled)} USDC in {typeof sampled === 'number' ? `its last ${plural(sampled, 'payment', 'payments')}` : 'the payments read'}.
            </p>
          </>
        )}
      </div>

      <div className="px-6 py-5 sm:px-9">
        <h4 className="text-[17px] font-semibold text-foreground">Last payments</h4>
        {d.recentPayments.length === 0 ? (
          <p className="mt-2 text-[15px] text-foreground/75">No USDC payments found.</p>
        ) : (
          <ul className="mt-2 divide-y divide-foreground/15">
            {d.recentPayments.map((p, i) => (
              <li key={p.txId ?? i} className="flex items-center gap-3 py-2 text-[15px]">
                <span className="w-[4.5rem] shrink-0 text-foreground/75">{(p.at && day(p.at)) || ''}</span>
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                  <AccountLink address={p.payer} />
                  {p.linked && <span className="rounded-full bg-warn/10 px-2.5 py-0.5 text-[13px] font-medium text-warn">linked</span>}
                </span>
                <span className="shrink-0 tabular-nums text-foreground/80">{formatUsdc(p.usdc)} USDC</span>
                {p.txId ? (
                  <a
                    href={txUrl(p.txId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="View this payment on the explorer"
                    className="-my-1 grid h-11 w-8 shrink-0 place-items-center text-accent hover:opacity-80 dark:text-[#b79cff]"
                  >
                    <ArrowUpRight size={17} />
                  </a>
                ) : (
                  <span className="w-8 shrink-0" />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="px-6 py-4 text-[15px] text-foreground/85 sm:px-9">
        <p className="flex flex-wrap items-center gap-x-1.5">
          <CheckCircle2 size={15} className="shrink-0 text-ok" aria-hidden="true" />
          Paid {formatUsd(amountUsd)}. Receipt: <TxLink tx={tx} />
        </p>
        {typeof report.checkedAt === 'string' && (
          <p className="mt-1 text-[15px] text-foreground/75">Read live from the Algorand ledger, {ago(report.checkedAt)}.</p>
        )}
      </div>
    </section>
  )
}
