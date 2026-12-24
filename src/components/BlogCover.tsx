import { type CSSProperties, type ReactNode } from 'react'
import { cn } from '../lib/utils'
import { StandingObject } from './site/ObjectPicture'
import { Owl, OwlOnDisc } from './site/Owl'
import { Coin, Rail } from './site/Rail'
import { Ring } from './site/Ring'
import { isObject, type SceneName } from './blog/covers'
import '../styles/reading.css'

/**
 * The covers of the blog: small still scenes built from the site's own parts.
 *
 * Everything in a scene stands on its lower edge, because the block around it stands on the
 * rail. One length, --s, is the height of the scene; every part is a share of it, so the same
 * scene works on a phone, on a wide block and on the stage of a post. Point at a cover and its
 * token rolls a little: that is the whole animation.
 *
 * Which post gets which scene is in blog/covers.ts.
 */

const s = (n: number) => `calc(${n} * var(--s))`

/** A token standing on the floor of the scene. x is its middle, in percent of the width. */
function Token({ size, x, lift = 0, still = false, children }: { size: number; x: number; lift?: number; still?: boolean; children?: ReactNode }) {
  return (
    <span className={cn('absolute block', !still && 'cover-roll')} style={{ width: s(size), height: s(size), left: `calc(${x}% - ${size / 2} * var(--s))`, bottom: s(lift) }}>
      <span className="absolute bottom-[-2%] left-[16%] h-[6%] w-[68%] rounded-full bg-black/30 blur-[3px]" />
      <span className={cn('relative block h-full w-full', !still && 'cover-turn')}>
        <Coin className="h-full w-full" />
      </span>
      {children}
    </span>
  )
}

function Window({ x, size = 0.96, children, light = false }: { x: number; size?: number; children?: ReactNode; light?: boolean }) {
  return (
    <span className="cover-ring absolute block" style={{ width: s(size), bottom: s(-0.032), left: `calc(${x}% - ${size / 2} * var(--s))` }}>
      <Ring tones={['violet']} sizes="300px" windowClassName={light ? 'bg-[var(--color-cream)] shadow-none' : undefined}>
        {children}
      </Ring>
    </span>
  )
}

/** A token inside the ring's window. left and size in percent of the window. */
function Inside({ left, size, bottom = 0 }: { left: number; size: number; bottom?: number }) {
  return (
    <span className="cover-roll absolute block aspect-square" style={{ left: `${left}%`, bottom: `${bottom}%`, width: `${size}%` }}>
      <span className="cover-turn block h-full w-full">
        <Coin className="h-full w-full" />
      </span>
    </span>
  )
}

function Parts({ scene }: { scene: SceneName }) {
  switch (scene) {
    case 'window':
      return (
        <Window x={50}>
          <Inside left={9} size={82} bottom={9} />
        </Window>
      )
    case 'pair':
      return (
        <Window x={50}>
          <Inside left={10} size={50} bottom={15} />
          <Inside left={41} size={50} bottom={15} />
        </Window>
      )
    case 'sizes':
      return (
        <>
          <Token size={0.12} x={12} />
          <Token size={0.22} x={24} />
          <Token size={0.4} x={43} />
          <Token size={0.74} x={76} />
        </>
      )
    case 'one':
      return <Token size={0.94} x={65} />
    case 'gather':
      return (
        <>
          <Token size={0.26} x={13} />
          <Token size={0.26} x={13 + 16} />
          <Token size={0.26} x={21} lift={0.225} />
          <Token size={0.84} x={71} />
        </>
      )
    case 'lanes':
      return (
        <>
          {[0.06, 0.4, 0.74].map((y, i) => (
            <span key={y} className="absolute inset-x-0 block" style={{ bottom: s(y) }}>
              <Rail height="calc(0.05 * var(--s))" />
              <span className="absolute inset-x-0 bottom-full block">
                <Token size={0.25} x={[66, 28, 80][i]} />
              </span>
            </span>
          ))}
        </>
      )
    case 'arriving':
      return (
        <>
          <Token size={0.46} x={19} />
          <Window x={66} />
        </>
      )
    case 'look':
      return (
        <>
          <Token size={0.4} x={20} />
          <span className="absolute bottom-[-1%] block" style={{ width: s(1.14), left: `calc(63% - 0.57 * var(--s))` }}>
            <OwlOnDisc disc="w-[84%]">
              <Owl pose="down" decorative blink={false} className="w-full" />
            </OwlOnDisc>
          </span>
        </>
      )
    case 'face':
      return (
        <Window x={50} light>
          <Owl pose="neutral" decorative blink={false} className="absolute left-[-7%] top-[7%] w-[114%]" />
        </Window>
      )
    case 'meet':
      return (
        <>
          <Token size={0.46} x={19} />
          <Window x={66} light>
            <Owl pose="down" decorative blink={false} className="absolute left-[-7%] top-[7%] w-[114%]" />
          </Window>
        </>
      )
    case 'two':
      return (
        <>
          <Window x={70} size={0.8} />
          <Token size={0.8} x={27} />
        </>
      )
    case 'row':
      return (
        <>
          {[14, 38, 62, 86].map((x) => (
            <Token key={x} size={0.4} x={x} />
          ))}
        </>
      )
    default:
      return null
  }
}

/** The scene alone, for a block that already has its colour. Set --s on it or around it. */
export function CoverScene({ scene, className, style }: { scene: SceneName; className?: string; style?: CSSProperties }) {
  return (
    <span aria-hidden="true" className={cn('cover-scene', className)} style={style}>
      {isObject(scene) ? (
        <span className="absolute bottom-0 left-1/2 block -translate-x-1/2" style={{ width: s(1.8) }}>
          <StandingObject name={scene} size={0.5} decorative sizes="(min-width: 1024px) 720px, 150vw" />
        </span>
      ) : (
        <Parts scene={scene} />
      )}
    </span>
  )
}
