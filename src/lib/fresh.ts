/**
 * Whether this tab still runs the version of the site that is online.
 *
 * A tab can stay open for days, and it goes on showing the version it was opened with. So when
 * somebody comes back to a tab, it looks once whether the site has been published since. If it
 * has, the next link opens its page anew instead of from the old files; and a page that has
 * nothing of the visitor on it renews itself at once.
 */
let old = false
export const tabIsOld = () => old

/** The entry file has the build's own name in it, so two versions never share one. Null in development. */
const ENTRY = /\/assets\/index-[\w-]+\.js/
const mine = () => [...document.scripts].map((s) => ENTRY.exec(s.src)?.[0]).find(Boolean) ?? null

async function online(): Promise<string | null> {
  try {
    // The empty page that every other page is made from: the same entry file, and a few KB.
    const res = await fetch('/shell.html', { cache: 'no-store', headers: { accept: 'text/html' } })
    return res.ok ? (ENTRY.exec(await res.text())?.[0] ?? null) : null
  } catch {
    return null
  }
}

/** Away for less than this is only a look at another tab. */
const AWAY_MS = 60_000

/** Watches the tab. `free` says whether the page may renew itself without taking anything from the visitor. */
export function watchFresh(free: () => boolean): () => void {
  const running = mine()
  if (!running) return () => {}
  let left = 0
  const onChange = async () => {
    if (document.visibilityState === 'hidden') {
      left = Date.now()
      return
    }
    if (old || !left || Date.now() - left < AWAY_MS) return
    const now = await online()
    if (!now || now === running) return
    old = true
    let again = ''
    try {
      again = sessionStorage.getItem('a-identity-fresh') ?? ''
      // Once per version: if the new page still carries the old name, it is not asked for twice.
      if (again !== now) sessionStorage.setItem('a-identity-fresh', now)
    } catch {
      again = now
    }
    if (again !== now && document.visibilityState === 'visible' && free()) window.location.reload()
  }
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}
