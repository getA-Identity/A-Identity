import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { kyaPresentation, type KyaPresentation } from '../lib/kya'
import { holderOf } from '../lib/mcp-client'
import { gaveUp } from '../lib/own-wallets'

/**
 * Whether an address we gave up holds an agent, kept for the visit.
 *
 * A list keeps what an agent once proved. Who holds it now is a question of its own: /explorer and
 * /check ask it, and answer "Don't pay" when it is an address we gave up. So every list and page of
 * the console asks too, and one agent never gets two answers.
 * One read for each agent, however many places show it, and only for those on screen: the server
 * answers 40 questions a minute from one visitor, and the free check needs them too.
 */
type Row = { id: string; kya?: string | null; onchainAgentId?: string | null }

/** By agent id. Null: it was asked about, and there was no answer. */
const useHeld = create<Record<string, boolean | null>>()(() => ({}))
const askedAt = new Map<string, number>()

function ask({ id, onchainAgentId }: Row): void {
  // Without a public ID there is nothing to hold. A read that got no answer is made again when the
  // agent is shown a minute later or more, and never sooner.
  if (!onchainAgentId || typeof useHeld.getState()[id] === 'boolean' || Date.now() - (askedAt.get(id) ?? 0) < 60_000) return
  askedAt.set(id, Date.now())
  void holderOf({ id, onchainAgentId }).then((holder) => useHeld.setState({ [id]: holder ? gaveUp(holder) !== null : null }))
}

/** How an agent stands, in the words of lib/kya.ts. Until there is an answer it stands as the server has it. */
export function useKya(agent: Row | null | undefined): KyaPresentation {
  const id = agent?.id
  const onchainAgentId = agent?.onchainAgentId
  useEffect(() => {
    if (id) ask({ id, onchainAgentId })
  }, [id, onchainAgentId])
  const held = useHeld((s) => (id ? s[id] : null))
  return kyaPresentation(held ? 'given-up' : agent?.kya)
}

/** The agents of a list that an address we gave up holds, by id. Undefined until every one was asked about. */
export function useGivenUp(rows: readonly Row[]): ReadonlySet<string> | undefined {
  useEffect(() => rows.forEach(ask), [rows])
  const held = useHeld()
  return useMemo(
    () => (rows.some((r) => r.onchainAgentId && !(r.id in held)) ? undefined : new Set(rows.filter((r) => held[r.id]).map((r) => r.id))),
    [rows, held],
  )
}
