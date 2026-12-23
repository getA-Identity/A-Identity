import { useEffect, useState } from 'react'
import { apiFetch } from '../../../lib/api'
import { CopyButton } from '../../site/CopyButton'
import { Fold } from '../../site/Fold'
import { Panel } from '../../ui/panel'

type CliCommand = { purpose: string; command: string; needsOtp: boolean }
type Plan = {
  address: string
  chain: string
  bootstrap: CliCommand[]
  commands: CliCommand[]
  notExpressible: string[]
  error?: string
}

/**
 * The same limits, mirrored to Circle's own wallet-policy engine.
 *
 * Circle Agent Wallets enforce transfer limits and recipient allowlists before a transfer
 * is submitted. This compiles the caps the owner already set into the exact CLI commands
 * that reproduce them there, making Circle's engine a fourth place the one number is
 * enforced. The commands are shown rather than run: an Agent Wallet is user-controlled,
 * so applying a policy needs the owner's own confirmation, and a server that did it
 * silently would be misrepresenting who holds the key.
 */
export default function CirclePolicyPanel({ agentId }: { agentId?: string }) {
  const [plan, setPlan] = useState<Plan | null>(null)

  useEffect(() => {
    if (!agentId) return
    let alive = true
    apiFetch(`/api/agents/circle-policy?agentId=${encodeURIComponent(agentId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && d && setPlan(d as Plan))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [agentId])

  if (!agentId || !plan || plan.error) return null

  return (
    <Panel padding="none" className="px-5 sm:px-7">
      <Fold title={<span className="text-[21px] font-semibold tracking-[-0.02em]">In a Circle wallet</span>} aside="Commands to copy" className="border-b-0">
        <p>
          Circle's Agent Wallets enforce spend policy at the wallet layer too. These are the exact
          commands that reproduce the caps you already set, so one number is enforced in four
          places. We generate them; you run them, because the wallet is yours.
        </p>
        <Commands title="Once, to set it up" list={plan.bootstrap ?? []} />
        <Commands title="Your limits, as Circle policies" list={plan.commands ?? []} />
        {(plan.notExpressible?.length ?? 0) > 0 && (
          <>
            <h4 className="mt-7 font-semibold text-foreground">What Circle's engine cannot express</h4>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[15px] leading-relaxed marker:text-foreground/50">
              {(plan.notExpressible ?? []).map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </>
        )}
      </Fold>
    </Panel>
  )
}

/** The commands of one group on one ink block, each with what it is for and its own copy button. */
function Commands({ title, list }: { title: string; list: CliCommand[] }) {
  if (list.length === 0) return null
  return (
    <>
      <h4 className="mt-7 font-semibold text-foreground">{title}</h4>
      <ul className="mt-3 divide-y divide-white/15 rounded-[20px] bg-ink text-cream">
        {list.map((c) => (
          <li key={c.command} className="py-3 pl-5 pr-2">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[15px] leading-snug text-cream/85">
                {c.purpose}
                {c.needsOtp && <span className="block text-sm text-[#fbbf24]">Needs your confirmation</span>}
              </span>
              <CopyButton value={c.command} what={c.purpose} className="shrink-0 text-cream/90 hover:bg-white/10 hover:text-cream" />
            </div>
            <pre className="mt-1 whitespace-pre-wrap break-all pr-3 font-mono text-[14px] leading-relaxed text-cream/95">{c.command}</pre>
          </li>
        ))}
      </ul>
    </>
  )
}
