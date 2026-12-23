import { type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { DisplayHeading, Lede } from '../ui/display'
import { Coin, Rail } from './Rail'
import { ObjectPicture } from './ObjectPicture'
import { type ObjectName } from './objects'
import { Owl, OwlOnDisc, type OwlPose } from './Owl'

/**
 * The top of an inner page: a stop on the rail.
 *
 * The title and one paragraph stand on the left, and on the right one thing stands on the rail
 * and says what the page is about: the owl in the pose that fits, or one of the six objects on
 * its ink block. The token has just rolled in beside it. The rail runs the full width of the
 * window, so every page reads as the next stop of the same line.
 *
 * The words are in the page from the first paint and never animate in.
 */
export type StageProp = { owl: OwlPose } | { object: ObjectName } | { node: ReactNode } | null

function Prop({ prop }: { prop: Exclude<StageProp, null> }) {
  if ('node' in prop) return <>{prop.node}</>
  if ('owl' in prop) {
    const wide = prop.owl === 'pointing'
    return (
      <OwlOnDisc className={cn('-mb-[5px] w-[230px] sm:w-[300px] lg:w-[380px]', wide && 'lg:w-[410px]')}>
        <Owl pose={prop.owl} eager className="w-full" />
      </OwlOnDisc>
    )
  }
  return (
    <div className="w-[min(100%,340px)] overflow-hidden rounded-t-[28px] bg-ink pt-6 sm:w-[380px] sm:rounded-t-[36px] lg:mt-12 lg:w-[440px]">
      <ObjectPicture name={prop.object} eager sizes="440px" className="scale-[1.12]" />
    </div>
  )
}

export default function PageStage({
  title,
  lede,
  above,
  children,
  prop = null,
  coin = true,
  width = 'default',
  className,
}: {
  title: ReactNode
  lede?: ReactNode
  /** A short line over the title: a way back, a date, a label. */
  above?: ReactNode
  /** Buttons, a form, a row of links under the paragraph. */
  children?: ReactNode
  prop?: StageProp
  coin?: boolean
  width?: 'default' | 'prose'
  className?: string
}) {
  return (
    <header className={cn('relative w-full overflow-x-clip bg-background text-foreground', className)}>
      <div
        className={cn(
          'mx-auto grid w-full items-end gap-x-12 px-5 sm:px-8',
          width === 'prose' ? 'max-w-[824px]' : 'max-w-[1224px]',
          prop ? 'lg:grid-cols-[minmax(0,1fr)_auto]' : '',
        )}
      >
        <div className={cn('pt-12 sm:pt-16 lg:pt-20', prop ? 'pb-8 lg:pb-20' : 'pb-12 sm:pb-16')}>
          {above && <div className="mb-5">{above}</div>}
          <DisplayHeading size="display" className="max-w-[17ch]">
            {title}
          </DisplayHeading>
          {lede && <Lede className="mt-5">{lede}</Lede>}
          {children && <div className="mt-8">{children}</div>}
        </div>
        {prop && (
          <div className="relative flex items-end justify-end gap-4 lg:gap-8">
            {coin && <Coin size={84} eager className="stage-coin mb-[-3px] h-14 w-14 shrink-0 sm:h-[84px] sm:w-[84px]" />}
            <Prop prop={prop} />
          </div>
        )}
      </div>
      <Rail height={20} />
      <div className="h-6" />
    </header>
  )
}
