/**
 * Short addresses (/start, /pricing, /company, /terms) are written twice: vercel.json redirects a
 * typed address before the app loads, and App.tsx does the same for a link inside it and for a
 * local build. These tests hold the two lists to each other, and to the parts of a page they name.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FAQ_ITEMS, GROUPS, faqSlug } from './faq.ts'

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

type Redirect = { source: string; destination: string; permanent: boolean }
const redirects = (JSON.parse(read('vercel.json')) as { redirects: Redirect[] }).redirects
const app = read('src/App.tsx')

const SHORT: Record<string, string> = {
  '/start': '/connect',
  '/pricing': '/faq#what-does-it-cost',
  '/company': '/manifesto',
  '/terms': '/privacy#terms',
}

test('each short address goes to the same place on the host and in the app, and never for good', () => {
  for (const [from, to] of Object.entries(SHORT)) {
    const onHost = redirects.filter((r) => r.source === from)
    assert.deepEqual(onHost, [{ source: from, destination: to, permanent: false }], `vercel.json: ${from}`)
    assert.ok(app.includes(`<Route path="${from}" element={<Navigate to="${to}" replace />} />`), `App.tsx: ${from}`)
  }
})

test('each one lands on a page the app has, and on a part of it that exists', () => {
  for (const to of Object.values(SHORT)) {
    const [path, part] = to.split('#')
    assert.ok(app.includes(`<Route path="${path}" element={<`), `App.tsx has no ${path}`)
    if (path === '/faq') assert.ok(FAQ_ITEMS.some((i) => faqSlug(i.q) === part), `no question at /faq#${part}`)
    if (path === '/privacy') assert.match(read('src/routes/Privacy.tsx'), new RegExp(`id="${part}"`))
  }
})

test('every category and question on /faq has an address of its own', () => {
  const ids = [...GROUPS.map((g) => g.category), ...FAQ_ITEMS.map((i) => i.q)].map(faqSlug)
  assert.deepEqual(ids.filter((id, i) => !id || ids.indexOf(id) !== i), [])
})
