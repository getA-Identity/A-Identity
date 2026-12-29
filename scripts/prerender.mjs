/**
 * Prerender the public routes to real HTML, into a committed directory.
 *
 * The problem this solves is not subtle: the deployed index.html has an empty
 * body, so every crawler that does not execute JavaScript sees zero words and
 * zero links. Google renders JS and coped; nothing else did. Seobility read the
 * homepage as 0 words and scored page quality 52 and links 0, and Lighthouse
 * mobile measured LCP at 7.7s because nothing at all is painted until a
 * megabyte of JavaScript has parsed.
 *
 * Rather than adopt a framework or a prerender plugin, this drives the app in
 * the browser we already depend on for tests, and writes what it rendered. The
 * output is a normal static file per route, which Vercel serves from the
 * filesystem before it ever consults the SPA rewrite, so nothing about routing
 * changes for a visitor with JavaScript.
 *
 * What is saved is the FIRST render (window.firstRender in src/main.tsx), not the
 * finished page: React can only take over the page it would have drawn itself. A page
 * that reads live data is therefore saved while it waits, which is also the honest
 * version, because a number saved last week is not live. At the end every saved page is
 * opened the way a visitor opens it, on a wide screen and on a phone, and the run fails
 * if React threw one away and drew it again.
 *
 * Deliberately excluded: everything under /app (auth-gated, nothing to show a
 * crawler) and the internal design surfaces.
 *
 * Output goes to `prerendered/`, which IS committed, and `npm run build` copies
 * it over dist. That indirection exists because Vercel's build container cannot
 * launch Chromium: it downloads fine and then dies on the sandbox. Rather than
 * make every deploy depend on a browser starting on someone else's machine, the
 * expensive step runs here, once, and the deploy just copies files.
 *
 * The cost of that trade is staleness, so `npm run check` hashes the sources
 * that determine this output and fails the build when they have moved on. Run
 * `npm run prerender` to refresh.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import playwright from 'playwright'
import { sourceHash } from './prerender-hash.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(ROOT, 'prerendered')
// PRERENDER_PORT lets two checkouts prerender at once. Nothing the snapshot keeps depends on
// the port: the guard below refuses any page that would bake in a localhost URL.
const PORT = Number(process.env.PRERENDER_PORT) || 4317
const BASE = `http://localhost:${PORT}`

// Refuse to start while something already answers on the port. Our own preview would then
// fail to bind under --strictPort, and the wait below would render whatever else is
// listening there, such as another checkout's build.
try {
  await fetch(BASE + '/', { signal: AbortSignal.timeout(1500) })
  console.error(`prerender: something already answers on ${BASE}; stop it or set PRERENDER_PORT`)
  process.exit(1)
} catch {
  // nothing listening, as it should be
}

/** Read the routes to prerender straight from the sitemap, so a new page cannot
 *  be published, listed for crawlers, and then left rendering blank for them. */
function routes() {
  const xml = readFileSync(join(ROOT, 'public/sitemap.xml'), 'utf8')
  const locs = [...xml.matchAll(/<loc>https:\/\/a-identity\.xyz([^<]*)<\/loc>/g)].map((m) => m[1] || '/')
  // /login is a form behind no content; prerendering it buys nothing and risks
  // baking in a transient auth state.
  return [...new Set(locs)].filter((p) => !p.startsWith('/app') && p !== '/login')
}

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
  cwd: ROOT,
  stdio: 'ignore',
})
const shutdown = () => server.kill()
process.on('exit', shutdown)
process.on('SIGINT', () => {
  shutdown()
  process.exit(1)
})

/** Wait for the preview server rather than sleeping a fixed amount. */
async function waitForServer(timeoutMs = 30_000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const r = await fetch(BASE + '/', { signal: AbortSignal.timeout(2000) })
      if (r.ok) return
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 400))
  }
  throw new Error('vite preview did not start in time')
}

await waitForServer()

/**
 * A build host without the Playwright browser downloaded should ship the site,
 * not fail. The consequence of skipping is the behaviour we had before this
 * script existed, which is bad for crawlers but not broken for people, and a
 * deploy that refuses to happen is worse than one that renders client-side. The
 * warning is loud because silently losing prerendering is how it stays lost.
 */
let browser
try {
  browser = await playwright.chromium.launch({
    // A CI container runs as root without the user namespaces Chromium's sandbox
    // needs, so it dies immediately with "Target page, context or browser has
    // been closed". Dropping the sandbox is safe here in a way it would not be
    // in a product: this process renders our own build, on a throwaway build
    // machine, and never loads third-party content. /dev/shm is tiny in most
    // containers, which crashes tabs, so shared memory moves to /tmp.
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  })
} catch (e) {
  server.kill()
  console.warn(
    `\n[prerender] SKIPPED: could not launch Chromium (${e.message.split('\n')[0]}).\n` +
      '[prerender] The site will ship client-rendered, which means crawlers that do\n' +
      '[prerender] not execute JavaScript will see an empty page. Install the browser\n' +
      '[prerender] on this host with: npx playwright install chromium\n',
  )
  process.exit(0)
}
// A desktop viewport so responsive branches render their fuller markup; the
// content is what matters here, not the layout that gets baked in.
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
// The snapshot is taken against a static server with no backend behind it, so a page that
// reads the backend when it opens would store "the read failed" as its content. The flag lets
// such a page keep its reads out of the stored copy (src/routes/Status.tsx does).
await ctx.addInitScript(() => {
  window.__A_IDENTITY_SNAPSHOT__ = true
})

const problems = []
const saved = new Map()
let written = 0

for (const route of routes()) {
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  try {
    await page.goto(BASE + route, { waitUntil: 'networkidle', timeout: 60_000 })

    // The head comes from the page that is open: its title, its description, its stylesheets.
    // The body is the first render, put into a copy so that the open page never notices.
    const { page: whole, first } = await page.evaluate(async () => {
      const first = await window.firstRender()
      const copy = document.implementation.createHTMLDocument('')
      copy.replaceChild(copy.importNode(document.documentElement, true), copy.documentElement)
      // Where scripts run, what stands in a <noscript> is one piece of text. The copy runs none and
      // would write that text out as words, for everybody to read on a page without scripts.
      for (const el of copy.querySelectorAll('noscript')) el.innerHTML = el.textContent
      const root = copy.getElementById('root')
      root.innerHTML = first
      // React asks for the first pictures once more, in front of the page. They are in it.
      for (const el of root.querySelectorAll(':scope > link')) el.remove()
      return { page: `<!DOCTYPE html>\n${copy.documentElement.outerHTML}\n`, first }
    })

    // Vite 8 writes the modulepreload links it adds for a lazy route with this server's origin
    // (http://localhost:4317/assets/...), where Vite 6 wrote /assets/.... Only our own assets
    // lose the origin here, so any other localhost address a page holds still trips the guard.
    const html = whole.split(`${BASE}/assets/`).join('/assets/')

    const words = first.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length
    if (words < 30) problems.push(`${route}: only ${words} words rendered`)
    // The mark React leaves where a part was not there yet, or broke.
    if (/<!--\$[!?]-->/.test(first)) problems.push(`${route}: a part of the page was missing in the first render`)
    if (/<noscript>\s*&lt;/.test(html)) problems.push(`${route}: what <noscript> holds was saved as words`)
    if (errors.length) problems.push(`${route}: page error ${errors[0].slice(0, 90)}`)
    // A local .env file can point a VITE_ variable at localhost (the docs site in dev), and
    // hydration keeps the href it finds, so the live page would link there until a reload.
    const local = html.match(/localhost(?::|%3A)\d+[^"'<\s]*/i)
    if (local) problems.push(`${route}: would bake in a localhost URL (${local[0].slice(0, 60)}); check .env.local`)

    const dir = route === '/' ? DIST : join(DIST, route)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'index.html'), html)
    saved.set(route, html)
    written++
    console.log(`  ${route.padEnd(50)} ${String(words).padStart(5)} words`)
  } catch (e) {
    problems.push(`${route}: ${e.message.slice(0, 100)}`)
  } finally {
    await page.close()
  }
}

/** The phone every saved page is opened on. */
const PHONE = { width: 390, height: 844 }

/**
 * Open every saved page as a visitor does, and see whether React kept it.
 *
 * The heading and the last thing on the page are remembered before any script runs. If React
 * finds one difference anywhere, it drops the whole page and draws a new one: these two are then
 * no longer part of the document. For the visitor that is a page that blinks and loses their place.
 *
 * On the phone the page is also searched for a swipe trap: a box that scrolls sideways and, without
 * anybody meaning it, up and down too. CSS turns overflow-y into auto as soon as overflow-x is auto,
 * so a row whose pictures hang below it takes the finger that wanted to move the page. Such a row
 * needs overflow-y: hidden. The menu of the top bar is meant to scroll, so it is left out.
 */
async function takenOver(route, html, viewport) {
  const visitor = await browser.newContext({ viewport })
  try {
    await visitor.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false })
      document.addEventListener('DOMContentLoaded', () => {
        const all = document.querySelectorAll('#root *')
        window.savedParts = [document.querySelector('#root h1') ?? all[0], all[all.length - 1]]
      })
    })
    await visitor.route((url) => url.href === BASE + route, (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }))
    const page = await visitor.newPage()
    await page.goto(BASE + route, { waitUntil: 'load', timeout: 60_000 })
    // React writes its own key on every element it takes over.
    const known = await page
      .waitForFunction(() => window.savedParts.every((el) => Object.keys(el).some((k) => k.startsWith('__reactFiber'))), null, { timeout: 8000 })
      .then(() => true, () => false)
    await page.waitForTimeout(250)
    const kept = known && (await page.evaluate(() => window.savedParts.every((el) => el.isConnected)))
    if (!kept) problems.push(`${route}: React did not take over the saved page at ${viewport.width} px, it drew it again`)
    if (viewport.width === PHONE.width) {
      const traps = await page.evaluate(() => {
        const scrolls = (overflow) => overflow === 'auto' || overflow === 'scroll'
        return [...document.querySelectorAll('body *')]
          .filter((el) => {
            if (el.scrollHeight <= el.clientHeight + 1 || el.closest('.bar-menu')) return false
            const { overflowX, overflowY } = getComputedStyle(el)
            return scrolls(overflowX) && scrolls(overflowY)
          })
          .map((el) => {
            const name = el.getAttribute('class')?.trim().replace(/\s+/g, ' ')
            return `<${el.localName}${name ? ` class="${name}"` : ''}> by ${el.scrollHeight - el.clientHeight} px`
          })
      })
      for (const trap of traps) problems.push(`${route}: traps an up-and-down swipe at ${viewport.width} px, ${trap}`)
    }
  } catch (e) {
    problems.push(`${route}: could not be opened as a visitor, ${e.message.slice(0, 100)}`)
  } finally {
    await visitor.close()
  }
}

/**
 * Addresses with a question in them, as our own links and our visitors carry them. They get the
 * same saved page, so what the page reads from its address has to come after the first render.
 */
const asking = ['/explorer?q=849980', '/check?q=%231259', '/check/algorand?q=1', '/check/celo?q=1', '/stellar?network=testnet', '/contact?topic=feedback', '/contact?topic=integration']

const visits = [...saved].flatMap(([route, html]) => [
  [route, html, { width: 1280, height: 900 }],
  [route, html, PHONE],
])
for (const address of asking) {
  const html = saved.get(address.split('?')[0])
  if (html) visits.push([address, html, { width: 1280, height: 900 }])
}
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let visit = visits.shift(); visit; visit = visits.shift()) await takenOver(...visit)
  }),
)

await browser.close()
server.kill()

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('prerender produced no homepage; refusing to write a broken snapshot')
  process.exit(1)
}

console.log(`\nprerendered ${written} routes, and opened each one as a visitor at 1280 and 390 px, and ${asking.length} addresses with a question`)
if (problems.length) {
  console.error('\nprerender problems:')
  for (const p of problems) console.error(`  - ${p}`)
  // A route that rendered nothing is the exact failure this script exists to
  // prevent, so it fails the build rather than shipping a blank page quietly.
  // Exit BEFORE stamping .sources.json: a failed run used to stamp first and
  // report after, so a snapshot this script itself rejected would pass the next
  // check:prerender on the strength of a fresh hash. The stale hash left behind
  // now keeps the build failing until a clean run replaces it.
  process.exit(1)
}

// Record what this snapshot was made from, so the build can tell when it is stale.
// Stamped only once the run is known good (see above).
writeFileSync(join(DIST, '.sources.json'), JSON.stringify({ hash: sourceHash(ROOT) }, null, 2) + '\n')
