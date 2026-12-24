import { useState } from 'react'
import { Panel } from '../ui/panel'

/** One family, tried on: the weight is a length of rail and the token is its handle. */
export default function TypeTester() {
  const [weight, setWeight] = useState(600)
  const [text, setText] = useState('Who gets the money?')
  return (
    <Panel className="rise overflow-hidden lg:p-12">
      <label className="sr-only" htmlFor="type-try">
        Type your own words
      </label>
      <textarea
        id="type-try"
        value={text}
        onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))}
        maxLength={60}
        rows={2}
        spellCheck={false}
        autoComplete="off"
        className="field-sizing-content block w-full resize-none overflow-hidden rounded-card bg-transparent text-[clamp(2.25rem,0.6rem+7vw,6.5rem)] leading-[1.05] tracking-[-0.045em] text-foreground outline-hidden placeholder:text-foreground/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-8 focus-visible:ring-offset-card"
        placeholder="Type here"
        style={{ fontWeight: weight }}
      />
      <div className="mt-8 grid gap-x-12 gap-y-8 border-t border-border pt-8 lg:grid-cols-2">
        <div>
          <label htmlFor="type-weight" className="flex items-baseline justify-between text-body font-medium">
            Weight <span className="font-mono text-small text-foreground/75">{weight}</span>
          </label>
          <input id="type-weight" type="range" min={100} max={900} step={10} value={weight} onChange={(e) => setWeight(Number(e.target.value))} className="rail-range mt-1" />
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 self-center text-body">
          <dt className="font-semibold">Geist 600</dt>
          <dd className="text-foreground/75">Headings, set tight</dd>
          <dt>Geist 400</dt>
          <dd className="text-foreground/75">Everything you read</dd>
          <dt className="font-mono text-small">Geist Mono</dt>
          <dd className="text-foreground/75">Addresses, hashes, code and nothing else</dd>
        </dl>
      </div>
    </Panel>
  )
}
