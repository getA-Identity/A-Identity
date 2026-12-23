import { useRef, useState, type KeyboardEvent } from 'react'
import { cn } from '../../lib/utils'
import { CodeBlock } from '../site/CodeBlock'
import { CopyButton } from '../site/CopyButton'
import { ObjectPicture } from '../site/ObjectPicture'

/**
 * Connect an agent: pick what you use, copy one line.
 *
 * The block is made to stand on a rail. The plug is lit on exactly the same ink as the code, so
 * the picture and the command are one object: the plug is about to go into the socket.
 *
 * Every line here is real and goes to a live production address; the last one calls the free
 * tool and needs no key.
 */
const TOOLS = [
  { key: 'claude-code', label: 'Claude Code', where: 'Run this in your terminal.', cmd: 'claude mcp add a-identity --transport http https://a-identity.xyz/mcp' },
  { key: 'claude-ai', label: 'Claude.ai', where: 'Settings, Connectors, Add custom connector. Paste this address.', cmd: 'https://a-identity.xyz/mcp' },
  { key: 'cursor', label: 'Cursor', where: 'Put this in .cursor/mcp.json.', cmd: '{ "mcpServers": { "a-identity": { "url": "https://a-identity.xyz/mcp" } } }' },
  {
    key: 'curl',
    label: 'curl',
    where: 'No setup: a free first check, no key needed.',
    cmd: `curl -X POST https://a-identity-asp.onrender.com/tools/trust_preview \\
  -H 'Content-Type: application/json' -d '{"agentId": "849980"}'`,
  },
] as const

/** One for each family of tools the server has. */
const ASKS = ['Verify agent 849980 before I pay it', 'What is the reputation score of agent 849980?', 'Find a KYA-verified translation agent and hire it for $2'] as const

export function ConnectBlock({ className }: { className?: string }) {
  const [at, setAt] = useState(0)
  const tabs = useRef<(HTMLButtonElement | null)[]>([])
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const to = (at + step + TOOLS.length) % TOOLS.length
    setAt(to)
    tabs.current[to]?.focus()
  }
  const t = TOOLS[at]
  return (
    <div className={cn('grid overflow-hidden rounded-t-[28px] bg-ink text-cream sm:rounded-t-[36px] lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)]', className)}>
      <div className="relative z-10 flex min-w-0 flex-col pt-5 sm:pt-8">
        <div role="tablist" aria-label="What your agent runs in" onKeyDown={onKey} className="no-scrollbar flex gap-1 overflow-x-auto px-4 py-1 sm:px-5">
          {TOOLS.map((x, i) => (
            <button
              key={x.key}
              ref={(el) => { tabs.current[i] = el }}
              type="button"
              role="tab"
              id={`connect-${x.key}`}
              aria-selected={at === i}
              aria-controls="connect-line"
              tabIndex={at === i ? 0 : -1}
              onClick={() => setAt(i)}
              className={cn(
                'min-h-11 shrink-0 rounded-full px-4 text-[15px] font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#a884ff]',
                at === i ? 'bg-cream text-ink' : 'text-cream/85 hover:bg-white/10 hover:text-cream',
              )}
            >
              {x.label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id="connect-line" aria-labelledby={`connect-${t.key}`} className="mt-4 min-h-[168px] lg:min-h-0">
          <CodeBlock key={t.key} title={t.where} code={t.cmd} className="rounded-none [&_pre]:whitespace-pre-wrap [&_pre]:pt-5 [&_pre]:[overflow-wrap:anywhere] lg:[&_pre]:text-base" />
        </div>
        <p className="hidden pb-9 pl-7 text-[15px] text-cream/80 lg:mt-auto lg:block">Everything the console can do becomes a tool your agent can call.</p>
      </div>
      <ObjectPicture name="plug" eager sizes="(min-width: 1024px) 520px, 92vw" className="plug-picture -mt-8 w-full max-lg:max-h-[300px] max-lg:object-cover lg:mb-[-4%] lg:ml-[-12%] lg:mt-0 lg:w-[116%] lg:max-w-none lg:self-end" />
    </div>
  )
}

/** Three things to say to an agent that is connected. Each one is a line to copy. */
export function FirstAsks({ className }: { className?: string }) {
  return (
    <ul className={cn('border-t border-foreground/15', className)}>
      {ASKS.map((a) => (
        <li key={a} className="flex items-center justify-between gap-4 border-b border-foreground/15 py-3">
          <span className="min-w-0 text-[clamp(1.0625rem,1rem+0.45vw,1.375rem)] font-medium leading-snug tracking-[-0.012em]">{a}</span>
          <CopyButton value={a} what={a} className="shrink-0" />
        </li>
      ))}
    </ul>
  )
}
