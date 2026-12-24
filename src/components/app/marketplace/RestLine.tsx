import { Button } from '../../ui/button'

/**
 * How many are on screen, how many are left out and why, and the one press that brings them back
 * or takes them away again. A list that hides something has to say so in the same breath.
 */
export default function RestLine({ text, showAll, rest, onToggle }: { text: string; showAll: boolean; /** How many the button brings back. With none there is no button. */ rest: number; onToggle: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <p aria-live="polite" className="min-w-0 max-w-[72ch] flex-1 basis-[280px] text-small text-foreground/75">
        {text}
      </p>
      {rest > 0 && (
        <Button type="button" variant="secondary" onClick={onToggle}>
          {showAll ? 'Leave them out again' : `Show the other ${rest}`}
        </Button>
      )}
    </div>
  )
}
