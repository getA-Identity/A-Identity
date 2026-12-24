import { createContext } from 'react'
import { type Tone } from '../site/Band'

/**
 * The ground of the head the top bar stands on. A screen's head tells the frame (AppPage), and
 * the bar takes its words from it, so they are light on ink and violet in every theme.
 */
export const ConsoleTone = createContext<(tone: Tone) => void>(() => {})
