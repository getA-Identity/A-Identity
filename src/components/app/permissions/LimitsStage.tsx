import { ObjectPicture } from '../../site/ObjectPicture'
import { Rail } from '../../site/Rail'
import { RollingToken } from '../settlements/RollingToken'

/**
 * The top of the Limits screen: what the saved rules mean, in one sentence, over today's
 * spending as a length of rail.
 *
 * The sentence reads every saved rule, not only the two amounts: with payments to people switched
 * off, or a list of receivers, "it may pay up to 2 USDC" alone would leave out half of them.
 *
 * The rail is the day. The token stands at what has been spent, and the lever stands where the
 * rail ends, at the daily cap, because that is the point where the decision becomes yours. The
 * lever is one picture lit on ink: its base has to stand on the rail, so its place follows from
 * its width (--w). The base starts 23% into the picture and its foot is 79% down.
 */
const money = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2))

export default function LimitsStage({
  name,
  cap,
  auto,
  narrowed,
  frozen,
  spent,
  left,
  resetsIn,
}: {
  name: string
  cap: number
  auto: number
  /** A kind of receiver is switched off, or there is a list of the only ones allowed. */
  narrowed: boolean
  frozen: boolean
  spent: number
  left: number
  resetsIn: string
}) {
  return (
    <div className="@container">
    <section data-tour="today" className="relative overflow-hidden rounded-panel tone tone-ink [--w:170px] @min-[330px]:[--w:212px] @xl:[--w:320px] @4xl:[--w:400px]">
      <div className="relative z-10 px-6 pt-6 @xl:max-w-[62%] @xl:px-8 @xl:pt-8">
        <h2 className="text-title font-semibold">The final decision is yours.</h2>
        <p className="mt-3 max-w-[46ch] text-lead text-foreground/85">
          {frozen
            ? `${name} is frozen. Every payment it asks for waits for you.`
            : auto <= 0
              ? `Every payment ${name} asks for waits for you.`
              : narrowed
                ? `On its own, ${name} may pay up to ${money(auto)} USDC at a time and ${money(cap)} USDC a day, and only to the receivers in your rules. Everything else waits for you.`
                : `On its own, ${name} may pay up to ${money(auto)} USDC at a time and ${money(cap)} USDC a day. Anything above that waits for you.`}
        </p>
      </div>

      <div className="relative mt-[calc(var(--w)*0.28)] @xl:mt-[calc(var(--w)*0.2)]">
        <ObjectPicture name="switch" decorative eager sizes="(min-width: 1024px) 400px, 330px" className="absolute bottom-0 right-[calc(var(--w)*-0.1)] w-[var(--w)] max-w-none translate-y-[21%] [mask-image:linear-gradient(to_right,transparent,#000_18%),linear-gradient(to_bottom,transparent,#000_24%)] [mask-composite:intersect]" />
        <div className="relative ml-6 mr-[calc(var(--w)*0.667+6px)] h-16 @xl:ml-8">
          <RollingToken
            at={cap > 0 ? spent / cap : 1}
            size={64}
            className="-mb-[2px]"
            beside={
              <span className="block leading-tight">
                <span className="block text-sub font-semibold tabular-nums">{spent.toFixed(2)}</span>
                <span className="block text-small text-foreground/80">spent<span className="hidden @min-[380px]:inline"> today</span></span>
              </span>
            }
          />
        </div>
      </div>
      <Rail height={16} className="relative z-[1]" />
      <dl className="relative z-10 flex flex-wrap justify-between gap-x-4 gap-y-1 px-6 pb-7 pt-6 text-small text-foreground/85 @xl:px-8">
        <div className="flex gap-1.5">
          <dt>Left today:</dt>
          <dd className="font-semibold tabular-nums text-foreground">{left.toFixed(2)} USDC</dd>
        </div>
        <div className="flex gap-1.5">
          <dt>Starts again:</dt>
          <dd className="tabular-nums">00:00 UTC, in {resetsIn}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt>Daily limit:</dt>
          <dd className="font-semibold tabular-nums text-foreground">{money(cap)} USDC</dd>
        </div>
      </dl>
    </section>
    </div>
  )
}
