import { type CSSProperties, type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { DisplayHeading, Lede } from '../ui/display'
import { type Tone } from './Band'
import { Flood, type Answer } from './Flood'
import { Coin, Rail } from './Rail'
import { StandingObject } from './ObjectPicture'
import { type ObjectName } from './objects'
import { Owl, OwlOnDisc, type OwlPose } from './Owl'

/**
 * The top of an inner page: a stop on the rail.
 *
 * The title and one paragraph stand on columns 1 to 7, and on columns 8 to 12 one thing stands
 * on the rail and says what the page is about: the owl in the pose that fits, or one of the six
 * objects. The stage has the same height on every page, so the rail stays where it is while
 * pages change, and its ground tells you where you are: lilac where you check, ink where the
 * records are, violet where you build, sand for the company.
 *
 * On ink an object needs no box, because the pictures were lit on exactly that ink. On any
 * other ground it stands in an ink block.
 *
 * The words are in the saved page and complete without any script.
 */
export type StageProp = { owl: OwlPose } | { object: ObjectName } | { node: ReactNode } | null

function Prop({ prop, tone }: { prop: Exclude<StageProp, null>; tone: Tone }) {
  if ('node' in prop) return <>{prop.node}</>
  if ('owl' in prop) {
    return (
      <OwlOnDisc className={cn('stage-rise stage-owl', prop.owl === 'pointing' && 'stage-owl-wide')}>
        <Owl pose={prop.owl} eager className="w-full" />
      </OwlOnDisc>
    )
  }
  return tone === 'ink' ? (
    <StandingObject name={prop.object} size={0.68} align="right" eager sizes="(min-width: 1024px) 1000px, 160vw" className="stage-rise" />
  ) : (
    <div className="stage-box stage-rise">
      <StandingObject name={prop.object} size={0.62} eager sizes="(min-width: 1024px) 860px, 150vw" />
    </div>
  )
}

/** The token that rolls in and waits, and leaves to the right as the page is read. */
export function StageCoin({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn('stage-coin-out pointer-events-none absolute bottom-[-3px] z-[1] block', className)}>
      <span className="block">
        <Coin size={92} eager className="stage-coin h-14 w-14 sm:h-[92px] sm:w-[92px]" />
      </span>
    </span>
  )
}

export default function PageStage({
  title,
  lede,
  above,
  children,
  prop = null,
  coin = true,
  tone = 'cream',
  answer,
  answerAt,
  className,
  style,
}: {
  title: ReactNode
  lede?: ReactNode
  /** A short line over the title: a way back, a date, a label. */
  above?: ReactNode
  /** Buttons, a form, a row of links under the paragraph. */
  children?: ReactNode
  prop?: StageProp
  coin?: boolean
  /** The ground. See Band for what each one means. */
  tone?: Tone
  /** On a page that gives an answer: its colour fills the stage. Null while there is none. */
  answer?: Answer | null
  answerAt?: { x: string; y: string }
  width?: 'default' | 'prose'
  className?: string
  style?: CSSProperties
}) {
  return (
    <header className={cn('stage tone', `tone-${tone}`, className)} style={style}>
      {answer !== undefined && <Flood answer={answer} at={answerAt} />}
      <div className="frame relative z-[2]">
        <div className="stage-in">
          <div className={cn('stage-words', !prop && 'stage-words-wide')}>
            {above && <div className="mb-4 text-small">{above}</div>}
            <DisplayHeading size="display" className="max-w-[17ch]">
              {title}
            </DisplayHeading>
            {lede && <Lede className="mt-5">{lede}</Lede>}
            {children && <div className="mt-8">{children}</div>}
          </div>
          {prop && (
            <div className="stage-prop">
              {coin && <StageCoin className="left-0 lg:left-[-72px]" />}
              <Prop prop={prop} tone={tone} />
            </div>
          )}
        </div>
      </div>
      <Rail height={24} className="stage-rail relative z-[1]" />
    </header>
  )
}
