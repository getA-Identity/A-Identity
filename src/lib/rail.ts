import { useEffect, useState } from 'react'
import { apiFetch } from './api'

/**
 * Helpers shared by /arc and the Arc section of the home page. Kept out of the component files
 * so fast refresh keeps working there.
 */

export function useCountUp(target: number | null, duration = 900) {
  const [value, setValue] = useState(0)
  useEffect(() => {
    if (target == null) return
    const start = performance.now()
    let raf = requestAnimationFrame(function tick(now) {
      const t = Math.min(1, (now - start) / duration)
      setValue(target * (1 - Math.pow(1 - t, 3)))
      if (t < 1) raf = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(raf)
  }, [target, duration])
  return value
}

/** A GET that answers null instead of throwing, so a slow rail never blanks a page. */
export async function getJson<T>(path: string): Promise<T | null> {
  try {
    const res = await apiFetch(path)
    return res.ok ? ((await res.json()) as T) : null
  } catch {
    return null
  }
}
