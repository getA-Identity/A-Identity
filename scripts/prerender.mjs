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
 * or hydration changes for a visitor with JavaScript.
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
let written = 0

for (const route of routes()) {
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  try {
    await page.goto(BASE + route, { waitUntil: 'networkidle', timeout: 60_000 })

    // Scroll the whole page so scroll-triggered reveals have run. Without this
    // every section below the fold is snapshotted at opacity 0, which is exactly
    // the content a crawler came for.
    await page.evaluate(async () => {
      const step = window.innerHeight
      for (let y = 0; y < document.body.scrollHeight; y += step) {
        window.scrollTo(0, y)
        await new Promise((r) => setTimeout(r, 120))
      }
      window.scrollTo(0, 0)
    })
    await page.waitForTimeout(600)

    // Strip the inline animation state framer leaves behind, so the static file
    // is not a page of invisible text if JavaScript never arrives.
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('[style*="opacity"]')) {
        const s = el.style
        if (s.opacity && Number(s.opacity) < 1) s.opacity = ''
        if (s.transform) s.transform = ''
      }
    })

    // Vite 8 writes the modulepreload links it adds for a lazy route with this server's origin
    // (http://localhost:4317/assets/...), where Vite 6 wrote /assets/.... Only our own assets
    // lose the origin here, so any other localhost address a page holds still trips the guard.
    const html = (await page.content()).split(`${BASE}/assets/`).join('/assets/')

    const words = await page.evaluate(() => (document.body.innerText || '').split(/\s+/).filter(Boolean).length)
    if (words < 30) problems.push(`${route}: only ${words} words rendered`)
    if (errors.length) problems.push(`${route}: page error ${errors[0].slice(0, 90)}`)
    // A local .env file can point a VITE_ variable at localhost (the docs site in dev), and
    // hydration keeps the href it finds, so the live page would link there until a reload.
    const local = html.match(/localhost(?::|%3A)\d+[^"'<\s]*/i)
    if (local) problems.push(`${route}: would bake in a localhost URL (${local[0].slice(0, 60)}); check .env.local`)

    const dir = route === '/' ? DIST : join(DIST, route)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'index.html'), html)
    written++
    console.log(`  ${route.padEnd(50)} ${String(words).padStart(5)} words`)
  } catch (e) {
    problems.push(`${route}: ${e.message.slice(0, 100)}`)
  } finally {
    await page.close()
  }
}

await browser.close()
server.kill()

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('prerender produced no homepage; refusing to write a broken snapshot')
  process.exit(1)
}

console.log(`\nprerendered ${written} routes`)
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
