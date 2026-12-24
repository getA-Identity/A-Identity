import type { ReactNode } from 'react'
import { DUR, EASE_ENTER } from '../../lib/motion'
import { Band, type Tone } from '../site/Band'

/**
 * The older name of a floor (site/Band), with the props its callers already use. New code uses
 * Band directly.
 */
export const reveal = {
  initial: { opacity: 0, y: 24 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '-80px' },
  transition: { duration: DUR.block, ease: EASE_ENTER },
}

export function SectionShell({
  children,
  id,
  size = 'default',
  surface = 'background',
  tone,
  className,
  innerClassName,
}: {
  children: ReactNode
  id?: string
  size?: 'default' | 'lg' | 'tight'
  width?: 'default' | 'prose' | 'wide'
  surface?: 'background' | 'card'
  tone?: Tone
  className?: string
  innerClassName?: string
}) {
  return (
    <Band id={id} tone={tone ?? (surface === 'card' ? 'white' : 'cream')} size={size === 'tight' ? 'tight' : 'default'} className={className} innerClassName={innerClassName}>
      {children}
    </Band>
  )
}
