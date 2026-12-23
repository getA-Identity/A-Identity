import { type CSSProperties } from 'react'
import { cn } from '../../lib/utils'

/**
 * The rail: the one line that runs through every page.
 *
 * The product's picture is a token rolling along a rail and through a gate, so the site is
 * built on that same rail. Where another site draws a hairline, this one lays track: headers
 * stand on it, blocks stand on it, the token rolls on it. It is decoration for a screen
 * reader and is hidden from one.
 */
export function Rail({ height, className, style }: { height?: number | string; className?: string; style?: CSSProperties }) {
  return (
    <div
      aria-hidden="true"
      className={cn('rail', className)}
      style={{ ...(height !== undefined ? { ['--rail-h' as string]: typeof height === 'number' ? `${height}px` : height } : {}), ...style }}
    />
  )
}

/** The token. One picture, three sizes; it is round and even, so it can roll without looking wrong. */
export function Coin({ size, className, style, eager = false }: { size?: number; className?: string; style?: CSSProperties; eager?: boolean }) {
  return (
    <img
      src="/scene/coin-320.webp"
      srcSet="/scene/coin-128.webp 128w, /scene/coin-320.webp 320w, /scene/coin-640.webp 640w"
      sizes={size ? `${size}px` : '160px'}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      decoding="async"
      loading={eager ? 'eager' : 'lazy'}
      className={cn('block aspect-square select-none', className)}
      style={style}
    />
  )
}
