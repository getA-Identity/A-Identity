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
 */
export type CoverSize = 'third' | 'large' | 'wide'

const HEIGHT: Record<CoverSize, string> = {
  third: 'min-h-[440px] lg:min-h-[480px]',
  large: 'min-h-[440px] sm:min-h-[500px] lg:min-h-[560px]',
  wide: 'min-h-[440px] sm:min-h-[500px] lg:min-h-[480px]',
}

export function PostBlock({
  post,
  lang,
  size = 'third',
  label,
  as: Heading = 'h2',
  className,
  linkClassName,
  style,
}: {
  post: BlogPost
  lang: Lang
  size?: CoverSize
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
          HEIGHT[size],
          linkClassName,
        )}
      >
        <span className={cn('relative z-10 block px-6 pt-6 sm:px-8 sm:pt-8', size !== 'third' && 'lg:px-10 lg:pt-10', wide && 'lg:w-7/12 lg:pr-0')}>
          <span className="block text-small text-foreground/80">
            {label && <span className="font-medium text-foreground">{label}, </span>}
            {view.chain}
          </span>
          <Heading className={cn('mt-3 max-w-[24ch] font-semibold underline-offset-[5px] [text-wrap:balance] group-hover:underline group-hover:decoration-2', size === 'third' ? 'text-title' : 'text-title lg:text-section')}>
            {view.title}
          </Heading>
          <span className="mt-3 block text-small text-foreground/80">
            {postDate(post, lang)}, {view.readingTime}
          </span>
        </span>
        <span className="block min-h-8 flex-1" />
        <CoverScene scene={scene} className={cn('w-full', size !== 'third' && 'cover-scene-large', wide && 'cover-scene-wide lg:absolute lg:bottom-0 lg:right-0 lg:w-[42%]')} />
      </Link>
    </li>
  )
}
