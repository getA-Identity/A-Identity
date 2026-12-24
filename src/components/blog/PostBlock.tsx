import { type CSSProperties, type ElementType } from 'react'
import { Link } from 'react-router-dom'
import { localized, postDate, postPath, type BlogPost, type Lang } from '../../lib/blog'
import { cn } from '../../lib/utils'
import { CoverScene } from '../BlogCover'
import { coverOf } from './covers'

/**
 * One post as a cover on the wall: its topic and title, and its scene standing at the foot, on
 * the rail. The whole cover is the link. All covers of one row are equally high whatever their
 * titles say; only the first row of the wall is larger than the others.
 *
 *   third   4 columns, the normal cover
 *   large   5 to 7 columns
 *   wide    all 12 columns; from 1024 px the scene stands beside the words
 *
 * On a phone every cover but the newest is `low`: its picture stands small in the right corner,
 * beside the date, so that more than one title fits on the screen.
 */
export type CoverSize = 'third' | 'large' | 'wide'

const HEIGHT: Record<CoverSize, string> = {
  third: 'sm:min-h-[440px] lg:min-h-[480px]',
  large: 'sm:min-h-[500px] lg:min-h-[560px]',
  wide: 'sm:min-h-[500px] lg:min-h-[480px]',
}

export function PostBlock({
  post,
  lang,
  size = 'third',
  low = true,
  label,
  as: Heading = 'h2',
  className,
  linkClassName,
  style,
}: {
  post: BlogPost
  lang: Lang
  size?: CoverSize
  low?: boolean
  /** Before the topic: "Newest". */
  label?: string
  as?: ElementType
  className?: string
  linkClassName?: string
  style?: CSSProperties
}) {
  const view = localized(post, lang)
  const { scene, tone } = coverOf(post)
  const wide = size === 'wide'
  return (
    <li className={className}>
      <Link
        to={postPath(post.slug, lang)}
        style={style}
        className={cn(
          'cover-block block-hit rise tone group relative flex h-full w-full flex-col overflow-hidden rounded-t-panel focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring',
          `tone-${tone}`,
          low ? 'max-sm:min-h-[232px]' : 'max-sm:min-h-[440px]',
          HEIGHT[size],
          linkClassName,
        )}
      >
        <span className={cn('relative z-10 block px-6 pt-6 sm:px-8 sm:pt-8', low && 'max-sm:flex max-sm:flex-1 max-sm:flex-col max-sm:pb-6', size !== 'third' && 'lg:px-10 lg:pt-10', wide && 'lg:w-7/12 lg:pr-0')}>
          <span className="block text-small text-foreground/80">
            {label && <span className="font-medium text-foreground">{label}, </span>}
            {view.chain}
          </span>
          <Heading className={cn('mt-3 max-w-[24ch] font-semibold underline-offset-[5px] [text-wrap:balance] group-hover:underline group-hover:decoration-2', size === 'third' ? 'text-title' : 'text-title lg:text-section')}>
            {view.title}
          </Heading>
          <span className={cn('mt-3 block text-small text-foreground/80', low && 'max-sm:mt-auto max-sm:w-[44%] max-sm:pt-6')}>
            {postDate(post, lang)}, <span className="inline-block">{view.readingTime}</span>
          </span>
        </span>
        <span className={cn('block min-h-8 flex-1', low && 'max-sm:hidden')} />
        <CoverScene scene={scene} className={cn('w-full', low && 'cover-scene-low max-sm:absolute max-sm:bottom-0 max-sm:right-0 max-sm:w-[48%]', size !== 'third' && 'cover-scene-large', wide && 'cover-scene-wide lg:absolute lg:bottom-0 lg:right-0 lg:w-[42%]')} />
      </Link>
    </li>
  )
}
