import { Rail } from '../../site/Rail'
import { RollingToken } from '../settlements/RollingToken'

/**
 * A hire in three steps, in the order the escrow runs them, on the rail. The token starts at the
 * first stop and rolls to the second when money of yours is being locked: the picture follows a
 * real hire and does not play by itself.
 */
const STEPS = ['Describe the job', 'USDC waits in escrow', 'You approve, the escrow releases it'] as const
const ALIGN = ['text-left', 'text-center', 'text-right'] as const

export default function HireStage({ at, waiting, running, onSee }: { /** 0, 1 or 2: which stop the hire of this visit has reached. */ at: 0 | 1 | 2; /** Hires that wait for the reader's answer. */ waiting: number; /** Hires that have not ended. */ running: number; onSee: () => void }) {
  return (
    <section aria-labelledby="hire-title" className="overflow-hidden rounded-[24px] bg-ink px-5 pb-7 pt-6 text-cream sm:px-8 sm:pb-8 sm:pt-8">
      <h2 id="hire-title" className="text-[clamp(1.625rem,1.3rem+1.3vw,2.25rem)] font-semibold leading-[1.08] tracking-[-0.03em]">
        Pay only for work you approve.
      </h2>
      {running > 0 && (
        <p className="mt-2.5 text-[17px] leading-snug text-cream/85">
          {waiting > 0 ? `${waiting} of your hires wait${waiting === 1 ? 's' : ''} for your answer.` : `${running} of your hires ${running === 1 ? 'is' : 'are'} running.`}{' '}
          <button type="button" onClick={onSee} className="-my-2 cursor-pointer rounded-lg py-2 font-medium text-cream underline underline-offset-4">
            See your hires
          </button>
        </p>
      )}
      <div className="mt-7 max-w-[860px]">
        <div className="relative h-14">
          <RollingToken at={at / 2} size={56} />
        </div>
        <Rail height={15} className="rounded-[3px]" />
        <ol className="mt-4 grid grid-cols-3 gap-3 text-[15px] leading-snug sm:text-[17px]">
          {STEPS.map((s, i) => (
            <li key={s} aria-current={i === at ? 'step' : undefined} className={`${ALIGN[i]} ${i === at ? 'font-medium' : 'text-cream/80'}`}>
              {s}
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
