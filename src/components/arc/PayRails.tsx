import { useEffect, useRef, useState } from 'react'
import { cn } from '../../lib/utils'
import { Fold } from '../site/Fold'
import { Coin } from '../site/Rail'

/**
 * Two ways to pay for the same answer, as two lengths of rail.
 *
 * The length of a rail is its price: both are drawn against the dearest price on the page, so
 * the visitor sees what the second way adds before reading a number. Pick another question and
 * both tokens roll to their new price. The numbers come from the two rails themselves; until
 * they arrive the tokens wait at the start, and if they never do, the page says so.
 */

/** Each tool, named by the question it answers. */
const QUESTIONS = [
  { tool: 'risk_check', ask: 'Should I pay this agent?' },
  { tool: 'verify_agent', ask: 'Is it who it says it is?' },
  { tool: 'reputation_score', ask: 'How has it behaved?' },
  { tool: 'counterparty_check', ask: 'Can these two trade?' },
  { tool: 'agent_passport', ask: 'Everything, in one answer' },
] as const

const money = (v: number) => `$${Number(v.toFixed(3))}`

function Lane({ name, text, price, share, failed }: { name: string; text: string; price: number | null; /** 0 to 1 of the dearest price shown. */ share: number; failed: boolean }) {
  const track = useRef<HTMLDivElement>(null)
  const coin = useRef<HTMLSpanElement>(null)
  // A token that has rolled this far has turned this much. The width is only known in the
  // browser, and the turn is written to the element, so the first render has nothing to guess.
  useEffect(() => {
    const t = track.current
    const c = coin.current
    if (!t || !c) return
    c.style.rotate = `${((t.clientWidth - c.offsetWidth) * share) / (c.offsetWidth / 2)}rad`
  }, [share])
  const far = share > 0.5
  return (
    <div>
      <h3 className="text-[clamp(1.25rem,1.14rem+0.5vw,1.625rem)] font-semibold leading-[1.2] tracking-[-0.018em]">{name}</h3>
      <p className="mt-2 max-w-[60ch] text-[17px] leading-relaxed text-foreground/75">{text}</p>
      <div ref={track} className="pay-lane relative mt-6 h-[104px] sm:h-[122px]">
        <div className="pay-lane-train absolute inset-0" style={{ ['--share' as string]: share }}>
          <span aria-hidden="true" className="rail absolute bottom-0 left-[-200vw] right-0 rounded-r-[4px] [--rail-h:18px]" />
          <span ref={coin} aria-hidden="true" className="pay-lane-coin absolute bottom-[15px] right-0 block h-[72px] w-[72px] sm:h-[92px] sm:w-[92px]">
            <Coin size={92} className="h-full w-full" />
          </span>
          <p className={cn('absolute bottom-[34px] whitespace-nowrap text-[clamp(2rem,1.4rem+2vw,3.25rem)] font-semibold leading-none tracking-[-0.035em] tabular-nums sm:bottom-[42px]', far ? 'right-[88px] sm:right-[116px]' : 'left-[calc(100%+18px)] sm:left-[calc(100%+24px)]')}>
            {price !== null ? (
              money(price)
            ) : failed ? (
              <span className="text-[17px] font-medium tracking-normal text-foreground/75">Price not read</span>
            ) : (
              <span aria-label="Reading the price" className="block h-[0.8em] w-[3ch] animate-pulse rounded-lg bg-current opacity-15 motion-reduce:animate-none" />
            )}
          </p>
        </div>
      </div>
    </div>
  )
}

export default function PayRails({ gatewayPrices, directFee, failed }: { gatewayPrices: Record<string, number> | null; directFee: number | null; /** Which of the two reads came back empty. */ failed: { gateway: boolean; direct: boolean } }) {
  const [tool, setTool] = useState<string>(QUESTIONS[0].tool)
  const gateway = gatewayPrices?.[tool] ?? null
  const direct = gateway !== null && directFee !== null ? gateway + directFee : null
  const dearest = gatewayPrices ? Math.max(...QUESTIONS.map((q) => (gatewayPrices[q.tool] ?? 0) + (directFee ?? 0))) : 0
  const share = (v: number | null) => (v !== null && dearest > 0 ? v / dearest : 0)

  return (
    <div>
      <fieldset>
        <legend className="text-[17px] font-medium">What does your agent want to know?</legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {QUESTIONS.map((q) => (
            <label key={q.tool} className="cursor-pointer">
              <input type="radio" name="arc-question" value={q.tool} checked={tool === q.tool} onChange={() => setTool(q.tool)} className="peer sr-only" />
              <span className="inline-flex min-h-11 items-center rounded-full bg-foreground/[0.07] px-5 text-[16px] font-medium transition-colors duration-150 hover:bg-foreground/[0.12] peer-checked:bg-foreground peer-checked:text-background peer-checked:hover:bg-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background">
                {q.ask}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-12 grid gap-14">
        <Lane
          name="From a Circle Gateway balance"
          text="Your agent signs against its Circle Gateway balance. Circle credits the call at once and settles on Arc in a batch. The price is the tool price, nothing added, and nobody on either side needs gas."
          price={gateway}
          share={share(gateway)}
          failed={failed.gateway}
        />
        <Lane
          name="Straight from any USDC wallet"
          text={`Your agent signs a transfer (EIP-3009) and we broadcast it. The settlement fee${directFee !== null ? ` (${money(directFee)})` : ''} is what that broadcast measurably costs on Arc, with headroom, and it is the only thing added.`}
          price={direct}
          share={share(direct)}
          failed={failed.gateway || failed.direct}
        />
      </div>
      <p className="mt-8 text-[15px] text-foreground/75">The longer the rail, the higher the price. Both are paid in USDC, and both prices are live, read from the rails themselves.</p>

      <Fold title="Every price, and the name of each tool" size="sm" className="mt-8 border-t">
        <table className="w-full text-left text-[16px] text-foreground">
          <thead>
            <tr className="text-[15px] text-foreground/75">
              <th scope="col" className="py-2 pr-4 font-medium">Question</th>
              <th scope="col" className="py-2 pr-4 text-right font-medium">Gateway</th>
              <th scope="col" className="py-2 text-right font-medium">Direct</th>
            </tr>
          </thead>
          <tbody>
            {QUESTIONS.map((q) => {
              const g = gatewayPrices?.[q.tool]
              return (
                <tr key={q.tool} className="border-t border-foreground/15 align-top">
                  <th scope="row" className="py-3 pr-4 font-medium leading-snug">
                    {q.ask}
                    <span className="block font-mono text-sm font-normal text-foreground/75">{q.tool}</span>
                  </th>
                  <td className="py-3 pr-4 text-right font-semibold tabular-nums">{g != null ? money(g) : failed.gateway ? 'not read' : '...'}</td>
                  <td className="py-3 text-right tabular-nums">{g != null && directFee !== null ? money(g + directFee) : failed.gateway || failed.direct ? 'not read' : '...'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Fold>
    </div>
  )
}
