/**
 * One rule that is on or off: what it is, what it does in the state it is in now, and the
 * switch. The state is also written as a word, because a knob on the left or on the right says
 * nothing to someone who has not learned which side is on.
 *
 * `danger` marks the one switch that stops everything, so turning it on looks different from
 * changing any other rule.
 */
export function Row({
  label,
  desc,
  on,
  danger,
  onChange,
}: {
  label: string
  desc: string
  on: boolean
  danger?: boolean
  onChange: () => void
}) {
  return (
    <div className="flex items-start justify-between gap-5 py-4">
      <div className="min-w-0">
        <div className="text-[17px] font-medium leading-snug">{label}</div>
        <div className="mt-1 max-w-[52ch] text-[15px] leading-snug text-foreground/75">{desc}</div>
      </div>
      <Toggle on={on} danger={danger} onChange={onChange} label={label} />
    </div>
  )
}

/** `label` is the switch's accessible name; the word beside the knob is for the eye. */
function Toggle({
  on,
  danger,
  onChange,
  label,
}: {
  on: boolean
  danger?: boolean
  onChange: () => void
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onChange}
      className="group -mr-1 -mt-2 inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2.5 rounded-full px-1 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span aria-hidden="true" className={`w-7 text-right text-[15px] ${on ? (danger ? 'font-medium text-danger' : 'font-medium') : 'text-foreground/70'}`}>
        {on ? 'On' : 'Off'}
      </span>
      <span aria-hidden="true" className={`relative h-8 w-[54px] rounded-full transition-colors duration-150 ${on ? (danger ? 'bg-danger' : 'bg-accent') : 'bg-foreground/30 group-hover:bg-foreground/40'}`}>
        <span className={`absolute left-1 top-1 h-6 w-6 rounded-full bg-white transition-transform duration-200 ease-[var(--ease-enter)] motion-reduce:transition-none ${on ? 'translate-x-[22px]' : ''}`} />
      </span>
    </button>
  )
}
