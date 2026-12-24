/**
 * No two pages may style the same class name.
 *
 * A browser keeps the styles of a page after the visitor has left it, and a link that is only pointed
 * at already loads the styles of the page behind it. So the sheets of all pages end up side by side.
 * The blocks of /roadmap and the towers of /proof once shared the name `.sky-block`: each page was
 * right on its own and broken as soon as the other had been open. Nothing else catches that, because
 * every other check opens a page fresh.
 *
 * Run: npm test
 */
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

const SRC = new URL('../', import.meta.url)
const read = (rel: string) => readFileSync(new URL(rel, SRC), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** The sheets every page has. What they name belongs to all pages, so a page sheet may refine it. */
const shared = [...read('index.css').matchAll(/@import '\.\/(styles\/[\w-]+\.css)'/g)].map((m) => m[1])
const pages = [...readdirSync(new URL('styles/', SRC)).map((f) => `styles/${f}`), 'console.css'].filter(
  (f) => f.endsWith('.css') && !shared.includes(f),
)

/** Every class a selector names. A selector is what stands before a brace and is not an at-rule. */
function classesOf(css: string): Set<string> {
  const found = new Set<string>()
  for (const [, before] of css.matchAll(/([^{}]+)\{/g)) {
    const selector = before.split(';').pop()?.trim() ?? ''
    if (!selector.startsWith('@')) for (const [, name] of selector.matchAll(/\.([A-Za-z_][\w-]*)/g)) found.add(name)
  }
  return found
}

test('no two page sheets style the same class', () => {
  assert.ok(shared.length > 0 && pages.length > 1, 'the sheets were not found where this test looks for them')
  const common = new Set(shared.concat('index.css').flatMap((f) => [...classesOf(read(f))]))
  const owner = new Map<string, string>()
  const twice: string[] = []
  for (const file of pages) {
    for (const name of classesOf(read(file))) {
      if (common.has(name)) continue
      const other = owner.get(name)
      if (other) twice.push(`.${name} in ${other} and ${file}`)
      else owner.set(name, file)
    }
  }
  assert.deepEqual(twice, [])
})
