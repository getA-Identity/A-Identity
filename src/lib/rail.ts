import { apiFetch } from './api'

/** A GET that answers null instead of throwing, so a slow rail never blanks a page. */
export async function getJson<T>(path: string): Promise<T | null> {
  try {
    const res = await apiFetch(path)
    return res.ok ? ((await res.json()) as T) : null
  } catch {
    return null
  }
}
