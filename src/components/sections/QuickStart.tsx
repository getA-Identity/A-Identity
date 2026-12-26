import { Fragment, useRef, useState, type KeyboardEvent } from 'react'
import { cn } from '../../lib/utils'
import { nth } from '../site/Band'
import { CopyButton } from '../site/CopyButton'
import { StandingObject } from '../site/ObjectPicture'

/**
 * Connect an agent: pick what you use, copy one line.
 *
 * The block stands on the stage's rail, at the right edge of the frame. The plug is lit on exactly
 * the same ink as the code, so the picture and the command are one object: the plug is about to
 * go into the socket. Its height does not change with the tool, so nothing jumps.
 *
 * Every line here is real and goes to a live production address; the last one asks the free check
 * and needs no key.
 */
const TOOLS = [
  { key: 'claude-code', label: 'Claude Code', where: 'Run this in your terminal.', cmd: 'claude mcp add a-identity --transport http https://a-identity.xyz/mcp' },
  { key: 'claude-ai', label: 'Claude.ai', where: 'Settings, Connectors, Add custom connector. Paste this address.', cmd: 'https://a-identity.xyz/mcp' },
  { key: 'cursor', label: 'Cursor', where: 'Put this in .cursor/mcp.json.', cmd: '{ "mcpServers": { "a-identity": { "url": "https://a-identity.xyz/mcp" } } }' },
  {
    key: 'curl',
    label: 'curl',
    where: 'No setup: a free first check, no account needed.',
    cmd: `curl -sG \\
  https://a-identity.xyz/api/arbitrum/check \\
  --data-urlencode 'q=#1259'`,
  },
] as const

/** One for each family of tools the server has. */
const ASKS = ['Check agent 104498 on Arc before I pay it', 'What is the score of agent 104498 on Arc?', 'Find a translation agent that proved its wallet and hire it for $2'] as const

/** A command may only break between its words: "--" on one line and "transport" on the next cannot be
 *  read. An address longer than the line breaks after one of its slashes, and the backslash at the end
 *  of a line stays with the word before it. */
const words = (cmd: string) =>
  cmd.split(/(\s+)(?!\\)/).map((w, i) =>
    i % 2 ? w : (
      <span key={i} className="inline-block max-w-full [overflow-wrap:anywhere]">
        {w.split(/(?<=[a-z0-9]\/)/).map((p, j) => (
          <Fragment key={j}>
            {j > 0 && <wbr />}
            {p}
          </Fragment>
        ))}
      </span>
    ),
  )

export function ConnectBlock() {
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
    <div className="connect-block tone tone-ink stage-rise flex w-full flex-col overflow-clip rounded-t-panel pt-5 sm:pt-6">
      <div role="tablist" aria-label="What your agent runs in" onKeyDown={onKey} className="no-scrollbar relative z-10 flex gap-1 overflow-x-auto px-3 py-1 sm:px-5 lg:max-xl:gap-0 lg:max-xl:px-3">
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
              'min-h-11 shrink-0 rounded-full px-4 text-small lg:max-xl:px-3 font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              at === i ? 'bg-foreground text-background' : 'text-foreground/85 hover:bg-foreground/10 hover:text-foreground',
            )}
          >
            {x.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="connect-line" aria-labelledby={`connect-${t.key}`} className="relative z-10 mt-2 min-h-[210px] lg:min-h-[190px]">
        <div className="flex items-start justify-between gap-4 pl-6 pr-3 pt-3 sm:pl-8">
          <p className="pt-2.5 text-body font-semibold leading-snug">{t.where}</p>
          <CopyButton key={t.key} value={t.cmd} what="the line" className="shrink-0" />
        </div>
        {/* A command of several lines keeps its own breaks. Where it is still too long it slides sideways,
            and on a phone it wraps, because an address cut off at the edge cannot be compared. */}
        <pre tabIndex={t.key === 'curl' ? 0 : undefined} className={cn('whitespace-pre-wrap px-6 pb-6 pt-4 font-mono text-small text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-8', t.key === 'curl' ? 'no-scrollbar leading-[1.7] sm:overflow-x-auto sm:whitespace-pre sm:[&_span>span]:w-max sm:[&_span>span]:max-w-none lg:max-xl:text-tiny lg:max-xl:leading-[1.7]' : 'sm:text-sub sm:leading-normal lg:max-xl:text-base')}>
          <code>
            {t.cmd.split('\n').map((line, i) => (
              <span key={line} className={cn('block', i > 0 && 'sm:pl-[2ch]')}>
                {words(line.trim())}
              </span>
            ))}
          </code>
        </pre>
      </div>
      <StandingObject name="plug" size={0.5} eager sizes="(min-width: 1024px) 760px, 140vw" className="mt-auto sm:max-lg:mx-auto sm:max-lg:w-3/4" />
    </div>
  )
}

/** Three things to say to an agent that is connected. Each one is a line to copy. */
export function FirstAsks({ className }: { className?: string }) {
  return (
    <ul className={cn('border-t border-border', className)}>
      {ASKS.map((a, i) => (
        <li key={a} className="rise flex min-h-[84px] items-center justify-between gap-4 border-b border-border py-4" style={nth(i)}>
          <span className="min-w-0 text-sub font-medium">{a}</span>
          <CopyButton value={a} what={a} className="-mr-4 shrink-0" />
        </li>
      ))}
    </ul>
  )
}
