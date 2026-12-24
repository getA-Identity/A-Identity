import { middleOf, putMood, useTheme } from '../ThemeProvider'
import { MOODS, moodOf } from '../../lib/moods'
import { cn } from '../../lib/utils'
import { MoodFace } from './MoodButton'
import { Coin } from './Rail'

/** All five moods side by side, to pick one by name: small in the menu, large on the brand page. */
export default function MoodPicker({ size = 'default', className }: { size?: 'default' | 'large'; className?: string }) {
  const { mood } = useTheme()
  if (size === 'large') {
    return (
      <div role="group" aria-label="Colours of the site" className={cn('mood-cards', className)}>
        {MOODS.map((m) => (
          <button
            key={m.id}
            type="button"
            aria-pressed={m.id === mood}
            onClick={(e) => putMood(m.id, middleOf(e.currentTarget))}
            className="mood-card"
            style={{ ['--mood-stage' as string]: m.stage, ['--mood-paper' as string]: m.paper, ['--mood-words' as string]: m.dark ? '#f2f2ee' : '#192837' }}
          >
            <span aria-hidden="true" className="mood-sky">
              <Coin size={76} className="mood-coin" />
            </span>
            <span aria-hidden="true" className="mood-rail" />
            <span className="mood-name text-sub font-semibold">{m.name}</span>
          </button>
        ))}
      </div>
    )
  }
  return (
    <div className={cn('mood-row', className)}>
      <div role="group" aria-label="Colours of the site" className="flex">
        {MOODS.map((m) => (
          <button key={m.id} type="button" aria-pressed={m.id === mood} aria-label={m.name} title={m.name} onClick={(e) => putMood(m.id, middleOf(e.currentTarget))} className="mood-pick">
            <MoodFace mood={m.id} />
          </button>
        ))}
      </div>
      <span aria-hidden="true" className="ml-2 min-w-[52px] text-small text-foreground/70">
        {moodOf(mood).name}
      </span>
    </div>
  )
}
