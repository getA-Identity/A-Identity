/**
 * Addresses that lead to another page are written twice: vercel.json redirects a typed address
 * before the app loads, and App.tsx does the same for a link inside it and for a local build.
 * These tests hold the two lists to each other, to one hop, and to the parts of a page they name.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { FAQ_ITEMS, GROUPS, faqSlug } from './faq.ts'

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

type Redirect = { source: string; destination: string; permanent: boolean }
const redirects = (JSON.parse(read('vercel.json')) as { redirects: Redirect[] }).redirects
const app = read('src/App.tsx')

const SHORT: Record<string, string> = {
  '/start': '/contact',
  '/connect': '/contact',
  '/feedback': '/contact?topic=feedback',
  '/pricing': '/faq#what-does-it-cost',
  '/company': '/contact',
  '/signup': '/login',
  '/stats': '/proof',
  '/algorand': '/check/algorand',
  '/use-cases/idle-usdc-parked-in-usyc': '/check',
}

/** The two addresses with a redirect of their own kind: a post that moved for good, and a skill file the app never serves. */
const MOVED_POST = ['/blog/instant-finality-algorand-agents', '/blog/x402-on-algorand-gasless-agent-payments'] as const
const MOVED_SKILL = [
  '/.well-known/agent-skills/guard-a-brokerage-agent/SKILL.md',
  '/.well-known/agent-skills/bound-an-agents-spending/SKILL.md',
] as const

test('each short address goes to the same place on the host and in the app, and never for good', () => {
  for (const [from, to] of Object.entries(SHORT)) {
    const onHost = redirects.filter((r) => r.source === from)
    assert.deepEqual(onHost, [{ source: from, destination: to, permanent: false }], `vercel.json: ${from}`)
    assert.ok(app.includes(`<Route path="${from}" element={<Navigate to="${to}" replace />} />`), `App.tsx: ${from}`)
  }
  const [post, newPost] = MOVED_POST
  assert.deepEqual(redirects.filter((r) => r.source === post), [{ source: post, destination: newPost, permanent: true }])
  assert.ok(app.includes(`<Route path="${post}" element={<Navigate to="${newPost}" replace />} />`), `App.tsx: ${post}`)
  const [skill, newSkill] = MOVED_SKILL
  assert.deepEqual(redirects.filter((r) => r.source === skill), [{ source: skill, destination: newSkill, permanent: false }])
})

test('each one lands on a page the app has, and on a part of it that exists', () => {
  for (const to of Object.values(SHORT)) {
    const [path] = to.split(/[?#]/)
    const part = to.split('#')[1]
    assert.ok(app.includes(`<Route path="${path}" element={<`), `App.tsx has no ${path}`)
    if (path === '/faq') assert.ok(FAQ_ITEMS.some((i) => faqSlug(i.q) === part), `no question at /faq#${part}`)
    // The parts of /privacy are listed with their words, and the page gives each floor its id.
    if (path === '/privacy') assert.match(read('src/lib/legal/privacy-copy.tsx'), new RegExp(`id: '${part}'`))
  }
  // The form opens on Feedback for the address that asks for it.
  assert.match(read('src/routes/Contact.tsx'), /params\.get\('topic'\)/)
  assert.match(read('src/routes/Contact.tsx'), /asked === 'feedback'/)
  // And on Integration, where every "Start an integration" button leads.
  assert.match(read('src/routes/Contact.tsx'), /asked === 'integration'\) setTopic\('Integration'\)/)
  for (const page of ['src/routes/HowItWorks.tsx', 'src/components/landing/InsideProduct.tsx']) {
    assert.match(read(page), /<Link to="\/contact\?topic=integration">\s+Start an integration/, page)
  }
  assert.ok(read('src/lib/blog.ts').includes(`slug: '${MOVED_POST[1].slice('/blog/'.length)}'`), 'the post it moved to is gone')
  assert.ok(existsSync(new URL(`../../public${MOVED_SKILL[1]}`, import.meta.url)), 'the skill it moved to is gone')
})

test('/terms is a page of its own, and /privacy still answers at #terms and leads to it', () => {
  // Until 2026-12-24 /terms was a short address for /privacy#terms. A host redirect left behind
  // would answer before the app loads and hide the terms page for good.
  assert.deepEqual(redirects.filter((r) => /^\/(tr\/)?(terms|privacy)$/.test(r.source)), [])
  assert.ok(existsSync(new URL('../routes/Terms.tsx', import.meta.url)), 'the terms page is gone')
  // Four addresses, each a page in the app and none of them a redirect inside it.
  assert.ok(app.includes('<Route path="/privacy" element={<Privacy />} />'))
  assert.ok(app.includes('<Route path="/terms" element={<Terms />} />'))
  assert.ok(app.includes('<Route path="/tr/privacy" element={<Privacy lang="tr" />} />'))
  assert.ok(app.includes('<Route path="/tr/terms" element={<Terms lang="tr" />} />'))
  // The part is in the copy, in both languages, and the page gives every part its id.
  const privacy = read('src/lib/legal/privacy-copy.tsx')
  assert.equal(privacy.match(/id: 'terms'/g)?.length, 2)
  assert.match(read('src/components/legal/LegalPart.tsx'), /<Band id=\{part\.id\}/)
  assert.match(privacy, /<LegalLink page="terms" lang="en">/)
  assert.match(privacy, /<LegalLink page="terms" lang="tr">/)
})

test('no redirect leads to another one', () => {
  const sources = new Set(redirects.map((r) => r.source))
  for (const r of redirects) assert.ok(!sources.has(r.destination.split(/[?#]/)[0]), `${r.source} takes two hops, through ${r.destination}`)
})

test('every category and question on /faq has an address of its own', () => {
  const ids = [...GROUPS.map((g) => g.category), ...FAQ_ITEMS.map((i) => i.q)].map(faqSlug)
  assert.deepEqual(ids.filter((id, i) => !id || ids.indexOf(id) !== i), [])
})

test('an address with no saved page is answered by the empty shell, not by the saved home page', () => {
  const { rewrites } = JSON.parse(read('vercel.json')) as { rewrites: { source: string; destination: string }[] }
  assert.deepEqual(rewrites.at(-1), { source: '/(.*)', destination: '/shell.html' })
  assert.match(read('scripts/apply-prerender.mjs'), /writeFileSync\(join\(DIST, 'shell\.html'\), freshShell\)/)
})
