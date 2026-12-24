import { useCallback, useEffect, useRef } from 'react'
import { apiFetch } from './api'

/**
 * Reading our service on a public page, so that a late, failed or odd answer stays calm.
 *
 * The site and the service are released separately, and a service can also accept a call and then
 * say nothing. So an answer is kept only when it has the shape the page draws, everything else
 * counts as a read that failed, and a read ends early enough for the page to say so.
 */

type Obj = Record<string, unknown>

export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
export const isStr = (v: unknown): v is string => typeof v === 'string'
export const isList = (v: unknown, fits: (item: unknown) => boolean = isObj): boolean => Array.isArray(v) && v.every(fits)
/** A field an older service may leave out. */
export const maybe = (v: unknown, fits: (v: unknown) => boolean) => v === undefined || v === null || fits(v)

/** Two tries of 12 seconds with a short rest: a service that never answers is reported within 30 seconds. */
export const TWO_TRIES = { retries: 1 } as const

/** A GET that gives the body in the expected shape, or throws. A refused answer carries its `status`. */
export async function readShape<T>(path: string, fits: (body: unknown) => boolean): Promise<T> {
  const res = await apiFetch(path, TWO_TRIES)
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
  const body: unknown = await res.json()
  if (!fits(body)) throw new Error('The answer has another shape')
  return body as T
}

/**
 * Reads at once and then every `everyMs`, never two at a time: a new read that replaced an open
 * one also threw away its failure, and the page then waited for ever. `read` asks `live()` before
 * it touches the page. Gives back "read now", for a button.
 */
export function useSteadyRead(read: (live: () => boolean) => Promise<unknown>, everyMs: number): () => void {
  const now = useRef<() => void>(() => {})
  useEffect(() => {
    let alive = true
    let open = false
    const go = () => {
      if (open) return
      open = true
      void read(() => alive)
        .catch(() => {
          /* each read says its own failure on the page */
        })
        .finally(() => {
          open = false
        })
    }
    now.current = go
    go()
    const id = window.setInterval(go, everyMs)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [read, everyMs])
  return useCallback(() => now.current(), [])
}
