import { useEffect, useRef, useState } from 'react'
import { type BlogPost, type Lang } from '../../lib/blog'
import { cn } from '../../lib/utils'
import { Shelf } from '../site/Shelf'
import { Button } from '../ui/button'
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

/** How many covers a phone shows before the button (reading.css hides the others). */
const FIRST = 8

const MORE: Record<Lang, (n: number) => string> = {
  en: (n) => `Show all ${n} posts`,
  tr: (n) => `${n} yazının hepsini göster`,
}

export function Wall({ posts, lang, label, newest, again }: { posts: readonly BlogPost[]; lang: Lang; label: string; /** Said on the first cover when it is the newest post of all. */ newest?: string; /** The visitor chose a topic: the covers come up from the rail again. */ again: boolean }) {
  const [all, setAll] = useState(false)
  const wall = useRef<HTMLDivElement>(null)
  // One post alone is not worth a press.
  const cut = !all && posts.length > FIRST + 1
  // The button is gone once it is pressed, so the first cover it brought takes the focus.
  useEffect(() => {
    if (all) wall.current?.querySelectorAll('a')[FIRST]?.focus({ preventScroll: true })
  }, [all])
  let at = 0
  return (
    <div ref={wall} className="flex flex-col gap-[var(--head)]">
      {rows(posts.length).map((row, r) => {
        const from = at
        at += row.length
        return (
          <div key={r} className={cut && from >= FIRST ? 'wall-rest' : undefined}>
            <Shelf cols={1} from={r % 2 ? 'right' : 'left'} label={label} className="md:grid-cols-2 lg:grid-cols-12">
              {row.map(({ size, span }, i) => {
                const post = posts[from + i]
                return <PostBlock key={post.slug} post={post} lang={lang} size={size} low={from + i > 0} className={cn(span, cut && from + i >= FIRST && 'wall-rest')} label={from + i === 0 ? newest : undefined} linkClassName={again ? 'wall-again' : undefined} />
              })}
            </Shelf>
          </div>
        )
      })}
      {cut && (
        <div className="wall-more">
          <Button type="button" variant="secondary" className="w-full" onClick={() => setAll(true)}>
            {MORE[lang](posts.length)}
          </Button>
        </div>
      )}
    </div>
  )
}
