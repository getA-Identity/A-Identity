import { create } from 'zustand'

/**
 * The stops of the page that is open, for the bar.
 *
 * A long page has its own row of stops under its title (StopsNav). When that row scrolls away,
 * the bar takes it over as a second floor. The two never talk to each other directly: the page
 * writes here what it has and where you are, the bar reads it.
 */
export type PageStop = { id: string; label: string }

export const useBarStops = create<{ stops: readonly PageStop[]; label: string; active?: string; shown: boolean }>(() => ({
  stops: [],
  label: '',
  shown: false,
}))
