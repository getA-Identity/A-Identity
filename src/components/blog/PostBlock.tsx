import type { ElementType } from 'react'
import { Link } from 'react-router-dom'
import { localized, postPath, type BlogPost, type Lang } from '../../lib/blog'
import { cn } from '../../lib/utils'
import { CoverScene } from '../BlogCover'
import { coverOf, TONE } from './covers'

/**
 * One post as a block on the shelf: the title in large type, and its scene standing at the
 * foot of the block. The whole block is the link. A wide block sets the scene beside the words
 * from 1024 px; everywhere else the words stand over it.
 */
export type BlockShape = 'low' | 'mid' | 'tall' | 'wide'

const SHAPE: Record<BlockShape, string> = {
  low: 'min-h-[352px] sm:min-h-[404px]',
  mid: 'min-h-[352px] sm:min-h-[440px]',
  tall: 'min-h-[352px] sm:min-h-[486px]',
  wide: 'min-h-[352px] sm:min-h-[440px] lg:min-h-[420px]',
}

export function PostBlock({ post, lang, shape, as: Heading = 'h2', className, linkClassName }: { post: BlogPost; lang: Lang; shape: BlockShape; as?: ElementType; className?: string; linkClassName?: string }) {
  const view = localized(post, lang)
  const { scene, tone } = coverOf(post)
  const quiet = tone === 'card' ? 'text-foreground/75' : tone === 'sand' ? 'text-ink/80' : 'opacity-85'
  const wide = shape === 'wide'
  return (
    <li className={cn(wide && 'lg:col-span-2', className)}>
      <Link
        to={postPath(post.slug, lang)}
        className={cn(
          'cover-block group relative flex h-full w-full flex-col overflow-hidden rounded-t-[30px] focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring',
          TONE[tone],
          SHAPE[shape],
          linkClassName,
        )}
      >
        <span className={cn('relative z-10 block px-7 pt-7 sm:px-8 sm:pt-8', wide && 'lg:w-[54%] lg:pr-0')}>
          <span className={cn('block text-[15px]', quiet)}>{view.chain}</span>
          <Heading className="mt-2 text-[clamp(1.4375rem,1.2rem+0.7vw,1.8125rem)] font-semibold leading-[1.12] tracking-[-0.026em] underline-offset-[5px] [text-wrap:balance] group-hover:underline group-hover:decoration-2">{view.title}</Heading>
          <span className={cn('mt-3 block text-[15px]', quiet)}>
            {post.date}, {view.readingTime}
          </span>
        </span>
        <span className="block min-h-6 flex-1" />
        <CoverScene scene={scene} className={cn('w-full', wide && 'cover-scene-wide lg:absolute lg:bottom-0 lg:right-0 lg:w-[52%]')} />
      </Link>
    </li>
  )
}
