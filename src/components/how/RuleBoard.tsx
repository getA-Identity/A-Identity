import { useId, useState } from 'react'
import { LayoutGroup, motion } from 'framer-motion'
import { ArrowRight, Eye, Pause } from 'lucide-react'
import { Link } from 'react-router-dom'
import { EASE_GLIDE, useReducedMotion } from '../../lib/motion'
import { cn } from '../../lib/utils'
import { type Answer } from '../site/Flood'
import { Coin } from '../site/Rail'
import { Ring } from '../site/Ring'
import { Button } from '../ui/button'

/**
 * "You decide what each answer does", as something you can do.
 *
 * On the left one choice per answer, on the right six example payments that follow the choice at
 * once: each rolls into the lane its answer now leads to. A visitor learns in one press that the
 * answer is ours and the consequence is theirs, which no sentence says as well.
 *
 * Below 1024 px the board stands under the rules and would be off the screen while a finger is on
 * a rule. So the same six tokens lie once more in a small strip that stays under the bar as long
 * as the rules are in view. It is a picture of the board and nothing else: the board has the
 * names and the sums, and its last line is the only one that is announced.
 *
 * It opens on the rule our own package starts with, only OK goes on, except that a careful
 * answer asks a person here instead of simply stopping.
 *
 * The six payments are examples, as the sentence above the board says. So its foot holds the way
 * on to a real one: the check at /check.
 */
type Act = 'go' | 'ask' | 'hold'
type Rule = Record<Answer, Act>

const ACTS: readonly { id: Act; name: string; lane: string; Icon: typeof Eye }[] = [
  { id: 'go', name: 'Let it through', lane: 'Goes out', Icon: ArrowRight },
  { id: 'ask', name: 'Ask a person', lane: 'A person looks', Icon: Eye },
  { id: 'hold', name: 'Hold it', lane: 'Held', Icon: Pause },
]
const ANSWERS: readonly { id: Answer; says: string; means: string; lit: string }[] = [
  { id: 'ok', says: 'OK to pay', means: 'The receiver has a record, and we found nothing against it.', lit: 'text-ok' },
  { id: 'careful', says: 'Be careful', means: 'It is new or unusual, or we know too little. A person should look first.', lit: 'text-warn' },
  { id: 'stop', says: "Don't pay", means: 'There is a clear reason to stop.', lit: 'text-danger' },
]
const PAYMENTS: readonly { id: string; sum: string; what: string; answer: Answer }[] = [
  { id: 'weather', sum: '$0.02', what: 'Weather data', answer: 'ok' },
  { id: 'research', sum: '$12.00', what: 'Research data', answer: 'careful' },
  // Under $1,000 on purpose: above it a check never says OK to pay.
  { id: 'invoice', sum: '$950.00', what: 'Invoice 218', answer: 'ok' },
  { id: 'ads', sum: '$240.00', what: 'Ad credits', answer: 'stop' },
  { id: 'maps', sum: '$0.40', what: 'A city map', answer: 'ok' },
  { id: 'report', sum: '$4.00', what: 'Market report', answer: 'careful' },
]
const START: Rule = { ok: 'go', careful: 'ask', stop: 'hold' }

/** Said when a choice deserves a word. */
const asides: Partial<Record<Answer, Partial<Record<Act, string>>>> = {
  stop: { go: 'You can. We would not.' },
  ok: { hold: 'Then nothing goes out.' },
  careful: { go: 'New receivers are paid at once.' },
}

const laneOf = (rule: Rule, answer: Answer) => ACTS.findIndex((a) => a.id === rule[answer])
const count = (n: number, one: string, many: string) => `${n === 0 ? 'None' : n} ${n === 1 ? one : many}`

export default function RuleBoard() {
  const [rule, setRule] = useState<Rule>(START)
  /** The rule before this one: a payment that changes lanes is drawn anew there, and rolls from where it was. */
  const [before, setBefore] = useState<Rule>(START)
  const reduced = useReducedMotion() ?? false
  const id = useId()
  const lanes = ACTS.map((a) => ({ ...a, items: PAYMENTS.filter((p) => rule[p.answer] === a.id) }))
  const [goes, asks, holds] = lanes.map((l) => l.items.length)

  return (
    <div className="grid-12 items-stretch !gap-y-8">
      <div className="flex flex-col gap-3 lg:col-span-5">
        <div aria-hidden="true" className="rule-strip tone tone-ink">
          <LayoutGroup id={`${id}-strip`}>
            {lanes.map((l) => (
              <span key={l.id} className="min-w-0">
                <span className="block text-tiny font-medium text-foreground/85">{l.lane}</span>
                <span className="rule-strip-coins">
                  {l.items.map((p) => (
                    <motion.span key={p.id} layout layoutId={`${id}-strip-${p.id}`} transition={{ duration: reduced ? 0 : 0.6, ease: EASE_GLIDE }} className="block">
                      <Ring whole tone={p.answer} sizes="28px" className="w-7" windowClassName="shadow-none">
                        <Coin size={26} className="absolute left-[8%] top-[8%] h-[84%] w-[84%]" />
                      </Ring>
                    </motion.span>
                  ))}
                  {l.items.length === 0 && <span className="text-small text-foreground/75">None</span>}
                </span>
              </span>
            ))}
          </LayoutGroup>
        </div>
        {ANSWERS.map((a) => (
          <fieldset key={a.id} className="rise rule rounded-panel bg-card p-5 text-card-foreground sm:p-6">
            <legend className="sr-only">What happens after {a.says}</legend>
            <span className="flex items-center gap-4">
              <Ring whole tone={a.id} sizes="52px" className="w-[52px] shrink-0" windowClassName="shadow-none">
                <Coin size={48} className="absolute left-[8%] top-[8%] h-[84%] w-[84%]" />
              </Ring>
              <span className="min-w-0">
                <span className={cn('block text-title font-semibold', a.lit)}>{a.says}</span>
                <span className="block text-small text-card-foreground/75">{a.means}</span>
              </span>
            </span>
            <span className="rule-row mt-5">
              {ACTS.map((x) => (
                <label key={x.id} className="rule-pick">
                  <input type="radio" name={`${id}-${a.id}`} value={x.id} checked={rule[a.id] === x.id} onChange={() => { setBefore(rule); setRule({ ...rule, [a.id]: x.id }) }} className="sr-only" />
                  <span>{x.name}</span>
                </label>
              ))}
            </span>
            <span className="mt-3 block text-small text-card-foreground/75">{asides[a.id]?.[rule[a.id]] ?? `${PAYMENTS.filter((p) => p.answer === a.id).length} of the 6 payments.`}</span>
          </fieldset>
        ))}
      </div>

      <div className="tone tone-ink @container flex flex-col overflow-hidden rounded-panel lg:col-span-7">
        <h3 className="px-6 pt-6 text-title font-semibold sm:px-8 sm:pt-8">Six payments, your rule.</h3>
        <LayoutGroup id={id}>
          <div className="lanes">
            {lanes.map((l, n) => (
              <section key={l.id} aria-label={l.lane} className="lane">
                <h4 className="flex items-center gap-2 text-small font-medium text-foreground/85">
                  <l.Icon size={16} aria-hidden="true" />
                  {l.lane}
                </h4>
                <ul>
                  {l.items.map((p) => (
                    <motion.li key={p.id} layout layoutId={`${id}-${p.id}`} transition={{ duration: reduced ? 0 : 0.7, ease: EASE_GLIDE }} className="pay">
                      <Ring whole tone={p.answer} sizes="40px" className="w-8 shrink-0 sm:w-10 lg:max-xl:w-8" windowClassName="shadow-none">
                        <motion.span className="absolute left-[8%] top-[8%] block h-[84%] w-[84%]" initial={{ rotate: reduced ? 0 : laneOf(before, p.answer) * 360 }} animate={{ rotate: reduced ? 0 : n * 360 }} transition={{ duration: 0.7, ease: EASE_GLIDE }}>
                          <Coin size={36} className="h-full w-full" />
                        </motion.span>
                      </Ring>
                      <span className="min-w-0">
                        <span className="block text-body font-semibold leading-tight tabular-nums">{p.sum}</span>
                        <span className="block text-tiny text-foreground/75 sm:text-small">{p.what}</span>
                      </span>
                      <span className="sr-only">, {ANSWERS.find((a) => a.id === p.answer)?.says}</span>
                    </motion.li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </LayoutGroup>
        {/* Side by side where the board is wide enough, which beside the rules it is not always. */}
        <div className="mt-auto flex flex-col gap-4 border-t border-border px-6 py-5 sm:px-8 @xl:flex-row @xl:items-center @xl:justify-between @xl:gap-6">
          {/* Where a sentence fits a line the summary has two lines under every rule, so the foot keeps its height while the payments move. */}
          <p aria-live="polite" className="text-body [text-wrap:balance]">
            <span className="@min-[352px]:block">{count(goes, 'goes', 'go')} out without anybody looking.</span>{' '}
            <span className="@min-[352px]:block">
              {count(asks, 'waits', 'wait')} for a person. {count(holds, 'is', 'are')} held.
            </span>
          </p>
          <Button asChild className="shrink-0 max-sm:w-full sm:w-fit">
            <Link to="/check">
              Try a real check <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>
    </div>
  )
}
