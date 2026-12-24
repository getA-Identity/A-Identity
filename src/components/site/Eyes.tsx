import { useEffect, useRef, useState } from 'react'

/**
 * The resting owl looks at what you do.
 *
 * Its two pupils are cut free of the picture. With a mouse they follow the pointer; on a phone,
 * where there is none, the owl glances about for its first minute and looks at where you touch.
 * In the saved page and for a visitor who asked for less motion this part is not there at all
 * and the owl is the plain picture, so nothing changes place when it wakes up.
 */

/** How far a pupil can go inside its lilac disc, as a share of its own size. */
const REACH = { x: 19, y: 17 }
type Look = (x: number, y: number) => void

// One set of listeners for every owl on the page.
const owls = new Set<Look>()
let last: { x: number; y: number } | null = null
const spread = (e: PointerEvent) => {
  last = { x: e.clientX, y: e.clientY }
  for (const look of owls) look(e.clientX, e.clientY)
}
const listen = (look: Look) => {
  if (!owls.size) {
    window.addEventListener('pointermove', spread, { passive: true })
    window.addEventListener('pointerdown', spread, { passive: true })
  }
  owls.add(look)
  return () => {
    owls.delete(look)
    if (owls.size) return
    window.removeEventListener('pointermove', spread)
    window.removeEventListener('pointerdown', spread)
  }
}

export default function Eyes() {
  const [awake, setAwake] = useState(false)
  const root = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    const set = () => setAwake(!still.matches)
    set()
    still.addEventListener('change', set)
    return () => still.removeEventListener('change', set)
  }, [])

  useEffect(() => {
    const el = root.current
    if (!awake || !el) return
    let frame = 0
    let seen = 0
    const turn = (x: number, y: number) => {
      el.style.setProperty('--ex', x.toFixed(3))
      el.style.setProperty('--ey', y.toFixed(3))
    }
    const look: Look = (px, py) => {
      seen = performance.now()
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect()
        if (!r.width || r.bottom < -200 || r.top > window.innerHeight + 200) return
        const dx = px - (r.left + r.width / 2)
        const dy = py - (r.top + r.height / 2)
        // Near things turn the eyes gently, far things all the way.
        const far = Math.hypot(dx, dy)
        const pull = Math.min(1, far / (r.width * 1.9)) / (far || 1)
        turn(dx * pull, dy * pull)
      })
    }
    const stop = listen(look)
    if (last) look(last.x, last.y)

    // Without a pointer to follow it looks about by itself: seven glances and then it rests.
    let n = 0
    const glance = () => {
      if (++n > 14) return
      if (performance.now() - seen > 2600) turn(n % 2 ? Math.cos(n * 2.4) * 0.9 : 0, n % 2 ? Math.sin(n * 1.7) * 0.5 : 0)
      timer = window.setTimeout(glance, n % 2 ? 1300 : 2900)
    }
    let timer = window.setTimeout(glance, 1800)
    return () => {
      stop()
      window.clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  }, [awake])

  if (!awake) return null
  return (
    <span ref={root} aria-hidden="true" className="owl-eyes" style={{ ['--rx' as string]: `${REACH.x}%`, ['--ry' as string]: `${REACH.y}%` }}>
      <img src="/owl/eye-plate.webp" alt="" draggable={false} className="absolute inset-0 h-full w-full" />
      <img src="/owl/pupil-left.webp" alt="" draggable={false} className="owl-pupil" style={{ left: '2.21%', top: '7.26%', width: '27.62%' }} />
      <img src="/owl/pupil-right.webp" alt="" draggable={false} className="owl-pupil" style={{ left: '71.55%', top: '9.68%', width: '24.86%' }} />
    </span>
  )
}
