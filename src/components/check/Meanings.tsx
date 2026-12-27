import { type ReactNode } from 'react'
import { Band, BandHead } from '../site/Band'
import { Owl, OwlOnDisc, type OwlPose } from '../site/Owl'
import { Shelf } from '../site/Shelf'
import { cn } from '../../lib/utils'
import { TONE_ICON, type Tone } from './tones'

/**
 * What the three answers mean, before anyone needs one. Each stands with the owl that will give
 * it, so an answer on the gate is something you have already met. The fourth thing we can say,
 * that we do not know, is no answer and has no block: a page that needs it says it in the sentence over the three.
 */
export type Meaning = { answer: 'ok' | 'careful' | 'stop'; label: string; text: ReactNode }

const LOOK: Record<Meaning['answer'], { pose: OwlPose; tone: Tone; words: string }> = {
  ok: { pose: 'ok', tone: 'good', words: 'text-ok' },
  careful: { pose: 'careful', tone: 'warn', words: 'text-warn' },
  stop: { pose: 'stop', tone: 'bad', words: 'text-danger' },
}

export default function Meanings({ title = 'Three answers. Each comes with its reason.', lede, items, from }: { title?: string; lede?: ReactNode; items: readonly Meaning[]; from?: 'left' | 'right' }) {
  return (
    <Band tone="white" stand>
      <BandHead title={title} lede={lede} />
      <Shelf label="What each answer means" from={from} className="md:grid-cols-3">
        {items.map((m) => {
          const { pose, tone, words } = LOOK[m.answer]
          const { Icon } = TONE_ICON[tone]
          return (
            <li key={m.answer}>
              <div className="rise tone tone-lilac flex h-full flex-col overflow-hidden rounded-t-panel">
                <div className="px-6 pt-6 sm:px-8 sm:pt-8 md:max-lg:px-5">
                  <h3 className={cn('flex items-center gap-2.5 text-title font-semibold md:max-lg:text-sub', words)}>
                    <Icon size={24} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />
                    {m.label}
                  </h3>
                  <p className="mt-3 text-body leading-snug text-foreground/85">{m.text}</p>
                </div>
                {/* The air over the bird is where its disc comes up on the dark page. */}
                <div className="mt-auto pt-10">
                  <OwlOnDisc className="mx-auto mb-[-5px] w-[190px] max-w-full lg:w-[240px]">
                    <Owl pose={pose} decorative className="w-full" />
                  </OwlOnDisc>
                </div>
              </div>
            </li>
          )
        })}
      </Shelf>
    </Band>
  )
}
