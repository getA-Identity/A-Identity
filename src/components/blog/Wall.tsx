import { type BlogPost, type Lang } from '../../lib/blog'
import { Shelf } from '../site/Shelf'
import { PostBlock, type CoverSize } from './PostBlock'

/**
 * The wall of covers: rows of three on their own lengths of rail, the newest one large on top.
 *
 * The first rows take what does not divide by three, so every row ends on the right edge of the
 * page and there is never a hole, however many posts a topic has. Between 768 and 1023 px a row
 * is two covers, and the odd one lies across both.
 */
type Row = readonly { size: CoverSize; span: string }[]

const THIRDS: Row = [
  { size: 'third', span: 'lg:col-span-4' },
  { size: 'third', span: 'lg:col-span-4' },
  { size: 'third', span: 'md:max-lg:col-span-2 lg:col-span-4' },
]
const WIDE: Row = [{ size: 'wide', span: 'md:col-span-2 lg:col-span-12' }]
const LEAD: Row = [
  { size: 'large', span: 'lg:col-span-7' },
  { size: 'large', span: 'lg:col-span-5' },
]
const HALVES: Row = [
  { size: 'large', span: 'lg:col-span-6' },
  { size: 'large', span: 'lg:col-span-6' },
]

function rows(n: number): Row[] {
  const rest = n % 3
  const top = rest === 1 ? [WIDE] : rest === 2 ? [LEAD] : n > 3 ? [WIDE, HALVES] : []
  const used = top.reduce((k, r) => k + r.length, 0)
  return [...top, ...Array.from({ length: (n - used) / 3 }, () => THIRDS)]
}

export function Wall({ posts, lang, label, newest, again }: { posts: readonly BlogPost[]; lang: Lang; label: string; /** Said on the first cover when it is the newest post of all. */ newest?: string; /** The visitor chose a topic: the covers come up from the rail again. */ again: boolean }) {
  let at = 0
  return (
    <div className="flex flex-col gap-[var(--head)]">
      {rows(posts.length).map((row, r) => {
        const from = at
        at += row.length
        return (
          <Shelf key={r} cols={1} from={r % 2 ? 'right' : 'left'} label={label} className="md:grid-cols-2 lg:grid-cols-12">
            {row.map(({ size, span }, i) => {
              const post = posts[from + i]
              return <PostBlock key={post.slug} post={post} lang={lang} size={size} className={span} label={from + i === 0 ? newest : undefined} linkClassName={again ? 'wall-again' : undefined} />
            })}
          </Shelf>
        )
      })}
    </div>
  )
}
