/**
 * The site's motion, in one place.
 *
 * Three easings, a handful of durations. Things arrive (ENTER), roll along the rail (GLIDE)
 * and draw themselves (DRAW). src/index.css carries the same three as --ease-* for plain CSS.
 *
 * Two rules every moving part of the site keeps:
 *  - Nothing in the first screen starts hidden. The saved page is what a visitor sees first,
 *    and hiding a title to fade it back in would blink.
 *  - Films and scenes go round by themselves, without buttons (founder, 2026-12-24): only while
 *    they are in view, with a rest between two rounds, and never for a visitor whose device asks
 *    for less motion. Everything else plays once.
 */
export const EASE_ENTER = [0.22, 1, 0.36, 1] as [number, number, number, number]
export const EASE_GLIDE = [0.55, 0, 0.1, 1] as [number, number, number, number]
export const EASE_DRAW = [0.05, 0.7, 0.1, 1] as [number, number, number, number]

/** Seconds. quick: a colour. base: a small part. block: a block standing up. scene: a scene beat. */
export const DUR = { quick: 0.15, base: 0.24, block: 0.6, scene: 0.9 } as const

/**
 * True in a browser that a program drives, which is how the build takes its snapshot. Scenes
 * do not start by themselves there, so the saved page holds the resting picture. Read it in an
 * effect, never while rendering: the first render has to match the saved page.
 */
export const driven = () => typeof navigator !== 'undefined' && navigator.webdriver === true
