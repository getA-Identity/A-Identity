import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { ArrowLeft, ArrowRight, ArrowUpRight, RotateCcw, RotateCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { CHAIN_BY_ID } from '../../lib/chains'
import { driven } from '../../lib/motion'
import { cn } from '../../lib/utils'
import ChainLogo from '../app/ChainLogo'
import { networkName } from '../proof/words'
import { OUR_AGENTS, idPageOf, keyOf, recordOf, type OnchainAgent } from '../sections/AgentRing'
import { Button } from '../ui/button'
import { Band, BandHead, nth, type Tone } from './Band'
import { Fold } from './Fold'
import { Coin, Rail, Rolling } from './Rail'

/**
 * The agents we hold, as cards that turn over.
 *
 * The front says which network and which number, the back what the agent does, who holds it, when
 * it was registered and which score of ours stands in public, each with its receipt. That score
 * and the one shown when an agent is looked up are two things (written once in public,
 * worked out live), so the card says which one it shows and the fold says how they differ. The cards stand on the rail
 * and turn on it like a plate on a table: the eye is as high as the rail, so the foot of a card
 * never leaves it. The first one turns by itself once, when a visitor reaches the row; after that
 * only a press turns one.
 *
 * It comes in two lengths. The home page shows the cards alone, and the floor ends on their rail.
 * With `full`, on /proof, a card also says what the public list is called and what became of a
 * score we took back, and the fold under the row tells each agent's story.
 *
 * Both sides are in the page from the start. The side that looks away is inert, so a keyboard and
 * a screen reader meet one side at a time.
 */
const GROUNDS = ['ink', 'violet', 'white', 'sand', 'cream'] as const

/** The name people use. Real or test money stands under it, so the name does not repeat it. */
const nameOf = (a: OnchainAgent) => networkName(CHAIN_BY_ID[a.chain].name).replace(/ test network$/, '')
const moneyOf = (a: OnchainAgent) => (CHAIN_BY_ID[a.chain].testnet ? 'Test money' : 'Real money')
/** The home page leads with the agents that hold real money. /proof keeps the order of the list. */
const REAL_FIRST = [...OUR_AGENTS].sort((a, b) => Number(CHAIN_BY_ID[a.chain].testnet) - Number(CHAIN_BY_ID[b.chain].testnet))
/** What being on the public list is worth by itself (mcp/src/reputation.ts): a score of exactly this counts nothing else. */
const ONLY_REGISTERED = 60
const briefly = (address: string) => `${address.slice(0, 6)}...${address.slice(-4)}`
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** One fact on the back. With a link the whole line is the link, as tall as a finger. */
function Line({ name, href, opens, children }: { name: string; href?: string; opens?: string; children?: ReactNode }) {
  const words = (
    <>
      <span className="text-foreground/85">{name}</span>{' '}
      <span className="ml-auto inline-flex items-center gap-1 whitespace-nowrap font-medium">
        {children}
        {opens && <span className="sr-only">, {opens}</span>}
        {href && <ArrowUpRight size={16} aria-hidden="true" className="agent-out" />}
      </span>
    </>
  )
  return (
    <li>
      {href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" draggable={false} className="agent-line">
          {words}
        </a>
      ) : (
        <span className="agent-line">{words}</span>
      )}
    </li>
  )
}

type Turn = 'over' | 'back' | undefined

function Card({ agent, at, turn, full, onTurn }: { agent: OnchainAgent; at: number; turn: Turn; full: boolean; onTurn: () => void }) {
  const over = turn === 'over'
  const name = nameOf(agent)
  const said = `${name}, ${moneyOf(agent).toLowerCase()}, agent number ${agent.tokenId}`
  const lean = (e: PointerEvent<HTMLLIElement>) => {
    if (e.pointerType !== 'mouse' || e.buttons) return
    const box = e.currentTarget.getBoundingClientRect()
    e.currentTarget.style.setProperty('--px', (((e.clientX - box.left) / box.width) * 2 - 1).toFixed(3))
    e.currentTarget.style.setProperty('--py', (((e.clientY - box.top) / box.height) * 2 - 1).toFixed(3))
  }
  const upright = (e: PointerEvent<HTMLLIElement>) => {
    e.currentTarget.style.removeProperty('--px')
    e.currentTarget.style.removeProperty('--py')
  }
  return (
    <li className={cn('agent rise', `agent-${GROUNDS[at % GROUNDS.length]}`)} data-turn={turn} style={nth(at)} onPointerMove={lean} onPointerLeave={upright}>
      <span aria-hidden="true" className="agent-shade" />
      <div className="agent-lean">
        <div className="agent-body">
          {/* The thickness of the card. */}
          <i aria-hidden="true" className="agent-core" />
          <i aria-hidden="true" className="agent-core agent-core-2" />
          <i aria-hidden="true" className="agent-side" />

          <div className="agent-face" inert={over}>
            <i aria-hidden="true" className="agent-light" />
            <button type="button" data-names className="agent-press" aria-label={`Turn over: ${said}`} onClick={onTurn} />
            <span className="flex items-start justify-between">
              <ChainLogo id={agent.chain} size={44} />
              <span aria-hidden="true" className="agent-knob">
                <RotateCw size={18} />
              </span>
            </span>
            <h3 data-names className="mt-4 text-sub font-semibold">
              {name}
            </h3>
            <p className="text-small text-foreground/85">{moneyOf(agent)}</p>
            <p className="agent-number" data-long={agent.tokenId.length > 4 ? 'yes' : agent.tokenId.length > 2 ? 'some' : undefined}>
              #{agent.tokenId}
            </p>
            <p className="text-body leading-snug text-foreground/85 [text-wrap:balance]">{agent.note}</p>
            <span aria-hidden="true" className="agent-coin">
              <Coin size={112} />
            </span>
          </div>

          <div className="agent-face agent-face-back" inert={!over}>
            <i aria-hidden="true" className="agent-light" />
            <button type="button" data-names className="agent-press" aria-label={`Turn back: ${said}`} onClick={onTurn} />
            <span className="flex items-start justify-between gap-3">
              <span className="min-w-0">
                <span data-names className="block text-body font-semibold leading-tight">
                  {name}
                </span>
                <span className="block text-small text-foreground/85">
                  #{agent.tokenId}, {moneyOf(agent).toLowerCase()}
                </span>
              </span>
              <span aria-hidden="true" className="agent-knob">
                <RotateCcw size={18} />
              </span>
            </span>
            <p className="mt-3 text-small leading-snug text-foreground/90">{agent.does}</p>
            <ul className="agent-lines">
              {full ? (
                <li>
                  <a href={recordOf(agent, 'address', agent.owner)} target="_blank" rel="noopener noreferrer" draggable={false} className="agent-line py-2 leading-snug">
                    <span className="text-foreground/85">In a wallet a person holds</span>{' '}
                    <span className="agent-line-low font-mono text-small font-medium">{briefly(agent.owner)}</span>
                    <ArrowUpRight size={16} aria-hidden="true" className="agent-out" />
                  </a>
                </li>
              ) : (
                <Line name="Holder" href={recordOf(agent, 'address', agent.owner)} opens="opens the holder's address">
                  <span className="font-mono">{briefly(agent.owner)}</span>
                </Line>
              )}
              <Line name="Registered" href={recordOf(agent, 'tx', agent.tx)} opens="opens the receipt">
                {agent.registered}
              </Line>
              {agent.anchor?.revoked ? (
                <Line name="Our score" href={recordOf(agent, 'tx', agent.anchor.revoked.tx)} opens="opens the receipt that took it back">
                  None in public now
                </Line>
              ) : agent.anchor ? (
                <Line name="Our public score" href={recordOf(agent, 'tx', agent.anchor.tx)} opens="opens the receipt">
                  {agent.anchor.score} of 1000
                </Line>
              ) : (
                <Line name="Our score">None in public now</Line>
              )}
              {full && agent.anchor?.revoked && (
                <li className="pb-2.5 text-tiny text-foreground/90">
                  The first one, {agent.anchor.score} of 1000, was taken back on <span className="whitespace-nowrap">{agent.anchor.revoked.on}</span>.
                </li>
              )}
              {agent.anchor && !agent.anchor.revoked && agent.anchor.score === ONLY_REGISTERED && (
                <li className="pb-2.5 text-tiny text-foreground/90">It only counts that it is registered.</li>
              )}
              <Line name="Public record" href={idPageOf(agent)} opens={`opens the page of agent number ${agent.tokenId}`}>
                Open
              </Line>
            </ul>
            {full && (
              <p data-dev className="agent-technical">
                Technical name: ERC-8004
              </p>
            )}
            <span aria-hidden="true" className="agent-coin agent-coin-back">
              <Coin size={44} />
            </span>
          </div>
        </div>
      </div>
    </li>
  )
}

/** The row: it is swiped, dragged with a mouse, moved with the two arrows or with the keyboard. */
function useRow() {
  const row = useRef<HTMLUListElement>(null)
  const [ends, setEnds] = useState({ first: true, last: false })
  const drag = useRef<{ x: number; from: number; on: boolean } | null>(null)
  const dragged = useRef(false)

  const measure = useCallback(() => {
    const el = row.current
    if (!el) return
    const first = el.scrollLeft < 2
    const last = el.scrollLeft > el.scrollWidth - el.clientWidth - 2
    setEnds((e) => (e.first === first && e.last === last ? e : { first, last }))
  }, [])

  const to = useCallback((left: number) => row.current?.scrollTo({ left, behavior: still() ? 'instant' : 'smooth' }), [])
  const step = () => {
    const [a, b] = Array.from(row.current?.children ?? []) as HTMLElement[]
    return a && b ? b.offsetLeft - a.offsetLeft : 300
  }
  const go = (by: number) => row.current && to((Math.round(row.current.scrollLeft / step()) + by) * step())

  /** Brings a card wholly between the two edges of the frame. */
  const show = (i: number) => {
    const el = row.current
    const card = el?.children[i] as HTMLElement | undefined
    if (!el || !card) return
    const room = el.clientWidth - 2 * parseFloat(getComputedStyle(el).paddingLeft)
    const left = i * step()
    if (left < el.scrollLeft) to(left)
    else if (left + card.offsetWidth > el.scrollLeft + room + 1) to(left + card.offsetWidth - room)
  }

  const hand = {
    onPointerDown: (e: PointerEvent<HTMLUListElement>) => {
      dragged.current = false
      if (e.pointerType === 'mouse' && e.button === 0) drag.current = { x: e.clientX, from: e.currentTarget.scrollLeft, on: false }
    },
    onPointerMove: (e: PointerEvent<HTMLUListElement>) => {
      const d = drag.current
      if (!d) return
      if (!(e.buttons & 1)) {
        drag.current = null
        return
      }
      const by = e.clientX - d.x
      if (!d.on && Math.abs(by) > 6) {
        d.on = true
        dragged.current = true
        e.currentTarget.setPointerCapture(e.pointerId)
        e.currentTarget.setAttribute('data-drag', '')
      }
      if (d.on) e.currentTarget.scrollLeft = d.from - by
    },
    onPointerUp: (e: PointerEvent<HTMLUListElement>) => {
      const d = drag.current
      drag.current = null
      e.currentTarget.removeAttribute('data-drag')
      if (!d?.on) return
      // It comes to rest on a card, on the next one when the hand was clearly going there.
      const at = e.currentTarget.scrollLeft / step()
      const by = e.currentTarget.scrollLeft - d.from
      to((Math.abs(by) > 40 ? (by > 0 ? Math.ceil(at) : Math.floor(at)) : Math.round(at)) * step())
    },
    onPointerCancel: (e: PointerEvent<HTMLUListElement>) => {
      drag.current = null
      e.currentTarget.removeAttribute('data-drag')
    },
    // The end of a drag is not a press.
    onClickCapture: (e: MouseEvent) => {
      if (!dragged.current) return
      dragged.current = false
      e.preventDefault()
      e.stopPropagation()
    },
    onDragStart: (e: MouseEvent) => e.preventDefault(),
    onScroll: measure,
  }
  return { row, ends, go, show, hand }
}

export default function AgentCards({ tone = 'lilac', id = 'agents', full = false }: { tone?: Tone; id?: string; /** The long form, on /proof. */ full?: boolean }) {
  const [turns, setTurns] = useState<Record<string, Turn>>({})
  const { row, ends, go, show, hand } = useRow()
  const pressed = useRef(false)
  const agents = full ? OUR_AGENTS : REAL_FIRST

  const button = (i: number) => row.current?.children[i]?.querySelector<HTMLButtonElement>('.agent-face:not([inert]) > button')
  const turn = (i: number) => {
    pressed.current = true
    const key = keyOf(agents[i])
    // At once, so the button of the other side can take the focus that this side is about to lose.
    flushSync(() => setTurns((t) => ({ ...t, [key]: t[key] === 'over' ? 'back' : 'over' })))
    button(i)?.focus({ preventScroll: true })
    show(i)
  }

  // The first card shows once that cards turn, as soon as it can be seen well.
  useEffect(() => {
    const first = row.current?.children[0]
    if (!first || driven() || still() || !('IntersectionObserver' in window)) return
    let wait: ReturnType<typeof setTimeout> | undefined
    const seen = new IntersectionObserver(
      ([e]) => {
        clearTimeout(wait)
        if (!e.isIntersecting) return
        wait = setTimeout(() => {
          seen.disconnect()
          if (!pressed.current && !first.contains(document.activeElement)) setTurns((t) => ({ ...t, [keyOf(agents[0])]: 'over' }))
        }, 1100)
      },
      { threshold: 0.75 },
    )
    seen.observe(first)
    return () => {
      clearTimeout(wait)
      seen.disconnect()
    }
  }, [row, agents])

  const keys = (e: KeyboardEvent<HTMLUListElement>) => {
    const i = Array.from(e.currentTarget.children).findIndex((c) => c.contains(e.target as Node))
    if (i < 0 || e.altKey || e.ctrlKey || e.metaKey) return
    if (e.key === 'Escape' && turns[keyOf(agents[i])] === 'over') turn(i)
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : -1
    if (next < 0 || next >= agents.length) return
    e.preventDefault()
    button(next)?.focus({ preventScroll: true })
    show(next)
  }

  return (
    <Band id={id} tone={tone} stand>
      <BandHead
        title="An agent can have a public ID."
        lede={`When a receiver has one, anyone can look up who holds it and since when. ${full ? 'These five are our own, as an example. Turn one over.' : 'These five are ours.'}`}
        aside={
          <div className="flex gap-2">
            <Button variant="secondary" size="icon" aria-label="Move the cards back" aria-disabled={ends.first} onClick={() => go(-1)}>
              <ArrowLeft size={20} aria-hidden="true" />
            </Button>
            <Button variant="secondary" size="icon" aria-label="Move the cards on" aria-disabled={ends.last} onClick={() => go(1)}>
              <ArrowRight size={20} aria-hidden="true" />
            </Button>
          </div>
        }
      />
      <div className="relative">
        <Rolling from="right" className="rail-bleed absolute bottom-5 z-0" />
        <Rail height={20} className="rail-bleed !absolute bottom-0" />
        <ul ref={row} aria-label="The agents we hold" className="agents rail-bleed" onKeyDown={keys} {...hand}>
          {agents.map((a, i) => (
            <Card key={keyOf(a)} agent={a} at={i} turn={turns[keyOf(a)]} full={full} onTurn={() => turn(i)} />
          ))}
        </ul>
      </div>
      {full && (
        <div className="pb-6 pt-8">
          <Fold title="Their story, what their scores mean, and two that are no longer ours" className="border-0 [&>div]:max-w-none [&>div]:pr-0">
            <Stories />
          </Fold>
        </div>
      )}
    </Band>
  )
}

const wordLink = 'font-medium text-accent underline decoration-1 underline-offset-4 hover:no-underline focus-visible:rounded focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'

function Story({ head, children }: { head: ReactNode; children: ReactNode }) {
  return (
    <div className="grid-12 !gap-y-3 border-t border-border py-6">
      <div className="lg:col-span-4">{head}</div>
      <div className="max-w-[68ch] space-y-2 lg:col-span-8">{children}</div>
    </div>
  )
}

/** A date or a short address stays on one line. */
const whole = (text: string) => text.split(/(\d{4}-\d\d-\d\d|0x\w+\.\.\.\w+)/).map((part, i) => (i % 2 ? <span key={i} className="whitespace-nowrap">{part}</span> : part))

/** Everything the cards are too small for. */
function Stories() {
  return (
    <>
      <Story head={<span className="font-medium text-foreground">Two kinds of score</span>}>
        <p>
          The score on a card is one we wrote in public. The score you see when you look an agent up is worked out live from our own record, so the two can differ. A public score of {ONLY_REGISTERED} only counts that the agent is registered.
        </p>
        <p>These are our own agents. Their scores are an example, not proof.</p>
      </Story>
      {OUR_AGENTS.map((a) => (
        <Story
          key={keyOf(a)}
          head={
            <span className="flex items-center gap-3">
              <ChainLogo id={a.chain} size={28} />
              <span className="font-medium text-foreground">
                <span data-names>{nameOf(a)}</span> #{a.tokenId}, {moneyOf(a).toLowerCase()}
              </span>
            </span>
          }
        >
          <p>{whole(a.mission)}</p>
          {a.anchor?.revoked && (
            <p>
              Receipts:{' '}
              <a className={wordLink} href={recordOf(a, 'tx', a.anchor.tx)} target="_blank" rel="noopener noreferrer">
                the score we gave
              </a>{' '}
              and{' '}
              <a className={wordLink} href={recordOf(a, 'tx', a.anchor.revoked.tx)} target="_blank" rel="noopener noreferrer">
                how we took it back
              </a>
              .
            </p>
          )}
          <p data-dev className="text-tiny text-foreground/75">
            {a.technical}
          </p>
        </Story>
      ))}
      <Story head={<span className="font-medium text-foreground">Not ours any more</span>}>
        <p>
          {whole('We registered two more agents, #73232 on Base and #1259 on Arbitrum One. An address we gave up on 2026-11-11 still holds them, so they are not ours and we do not vouch for them. Never pay that address and never send it money. The pages for ')}
          <Link className={wordLink} to="/proof/base">
            Base
          </Link>{' '}
          and{' '}
          <Link className={wordLink} to="/proof/arbitrum">
            Arbitrum One
          </Link>{' '}
          show them as former agents.
        </p>
      </Story>
    </>
  )
}

