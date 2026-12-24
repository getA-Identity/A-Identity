import { cn } from '../../lib/utils'
import { Coin } from '../site/Rail'
import '../../styles/product.css'

/** A score from 0 to 1000 as a length of rail, with the token at its end. The number stands next to it in words. */
export function ScoreRail({ score, size = 'default', className }: { score: number; size?: 'default' | 'lg'; className?: string }) {
  const to = Math.max(0, Math.min(100, score / 10))
  return (
    <span aria-hidden="true" className={cn('score-rail block', size === 'lg' && 'score-rail-lg', className)} style={{ ['--to' as string]: to }}>
      <span className="score-rail-laid" />
      <span className="score-rail-coin">
        <Coin size={size === 'lg' ? 52 : 28} className="h-full w-full" />
      </span>
    </span>
  )
}
