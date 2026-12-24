/**
 * The five moods of the site: the same pages in five sets of our own colours.
 *
 * A mood is one word on <html> (data-mood) and, for the two dark ones, the class `dark` beside
 * it. styles/moods.css holds what each one paints; no component knows which mood it is in. A
 * small script in index.html puts both there before the first paint, so a visitor never sees
 * another colour first.
 *
 * Green, amber and red are no moods and never will be: they are our three answers.
 *
 * This is a small store of its own rather than React state, because the saved pages are drawn in
 * the first mood: React has to be told that the server's answer and the visitor's may differ.
 */
export type Mood = 'cream' | 'violet' | 'sand' | 'night' | 'plum'
export type Point = { x: number; y: number }

export const MOODS: readonly {
  id: Mood
  name: string
  dark: boolean
  /** The first floor of a page, and the page under it: what a small picture of the mood shows. */
  stage: string
  paper: string
}[] = [
  { id: 'cream', name: 'Cream', dark: false, stage: '#e4dafb', paper: '#f2f2ee' },
  { id: 'violet', name: 'Violet', dark: false, stage: '#7342e2', paper: '#f1ecfd' },
  { id: 'sand', name: 'Sand', dark: false, stage: '#d3c9c2', paper: '#f1eeeb' },
  { id: 'night', name: 'Night', dark: true, stage: '#1f3a52', paper: '#0e161e' },
  { id: 'plum', name: 'Plum', dark: true, stage: '#35246f', paper: '#150f2e' },
]

export const FIRST: Mood = 'cream'
/** What the button offers on a page nobody has touched, and what the saved page therefore shows. */
export const SECOND: Mood = 'violet'

const KEY = 'a-identity-theme'
export const moodOf = (id: Mood) => MOODS.find((m) => m.id === id) ?? MOODS[0]

/** What was stored. The site had two themes before it had moods, and their names still count. */
function stored(): Mood {
  try {
    const v = window.localStorage.getItem(KEY)
    if (v === 'light') return 'cream'
    if (v === 'dark') return 'night'
    if (MOODS.some((m) => m.id === v)) return v as Mood
  } catch {
    /* private mode can refuse storage: the first mood then */
  }
  return FIRST
}

let now: Mood | null = null
let next: Mood = SECOND
/** The moods of this round nobody has seen yet, so all five come by before one comes back. */
let bag: Mood[] = []
const listeners = new Set<() => void>()

export const readMood = (): Mood => (now ??= stored())
export const readNext = (): Mood => next
export const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}
const tell = () => listeners.forEach((f) => f())

function paint(m: Mood) {
  const root = document.documentElement
  root.dataset.mood = m
  root.classList.toggle('dark', moodOf(m).dark)
}

/** Draws the mood after the next one: any of the others, but none twice in a round. */
export function draw() {
  const at = readMood()
  if (bag.length === 0) bag = MOODS.map((m) => m.id)
  bag = bag.filter((m) => m !== at)
  if (bag.length === 0) bag = MOODS.map((m) => m.id).filter((m) => m !== at)
  next = bag[Math.floor(Math.random() * bag.length)]
  tell()
}

/** Puts a mood on. `flush` lets the caller have React's part of it done before it goes on. */
export function wear(m: Mood, flush: (f: () => void) => void = (f) => f()) {
  now = m
  try {
    window.localStorage.setItem(KEY, m)
  } catch {
    /* it holds for this visit then */
  }
  paint(m)
  flush(draw)
}

/** For the first moment of a page the script in index.html did not reach (a test, an old copy). */
export function settle() {
  if (document.documentElement.dataset.mood !== readMood()) paint(readMood())
}
