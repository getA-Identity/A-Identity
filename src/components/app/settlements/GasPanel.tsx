import { useEffect, useState } from 'react'
import { apiFetch } from '../../../lib/api'
import { DemoPanel } from './DemoPanel'

type GasStory = {
  chain: string
  evmChainId: number
  gasPaidIn: string
  paymasterRelevant: boolean
  paymasterDeployed: boolean | null
  address: string
  note: string
}

/**
 * Who pays the agent's gas.
 *
 * This panel exists because the honest answer on Arc is more interesting than the
 * expected one. Circle Paymaster lets a smart account pay gas in USDC on chains where
 * gas is ETH; on Arc gas already IS USDC, so the paymaster has nothing to add. Rather
 * than claim an integration for the sake of a logo, the backend probes the published
 * paymaster address with eth_getCode and reports what it finds. Hits GET /api/arc/gas.
 */
export default function GasPanel() {
  const [gas, setGas] = useState<GasStory | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    apiFetch('/api/arc/gas')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: GasStory | null) => {
        if (typeof d?.gasPaidIn !== 'string') throw new Error('no fee')
        if (alive) setGas(d)
      })
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [])

  // The server adds a technical note in brackets after the name of the money. It stays below, for developers.
  const money = gas?.gasPaidIn.replace(/\s*\(.*\)$/, '')

  return (
    <DemoPanel
      title="What a payment costs to send"
      says={gas ? `Every network charges a small fee. Here it is paid in ${money}, so your agent needs no second currency just to pay fees.` : failed ? 'The network gave no answer about its fee. Open this tab again in a moment.' : 'Asking the network...'}
      where={null}
      moreTitle={gas ? `Circle Paymaster: ${(gas.paymasterRelevant ? (gas.paymasterDeployed ? 'Deployed and useful here' : 'Published, but no contract at the address') : 'Not needed on this chain').replace(/^./, (c) => c.toLowerCase())}` : undefined}
      more={
        gas ? (
          <>
            <p>
              On {gas.chain}, fees are paid in {gas.gasPaidIn}. {gas.note}
            </p>
            <p className="mt-3">
              An agent that has to hold a second token just to pay fees is not really autonomous. The paymaster's job is
              letting an account pay gas in USDC where the native token is something else.
            </p>
            <p className="mt-3">
              We probed the published address with <span className="font-mono text-small">eth_getCode</span> and report what came back, so
              this line is checked against the chain and not copied from a page.
            </p>
            <p className="mt-3 break-all font-mono text-tiny">{gas.address}</p>
          </>
        ) : undefined
      }
    />
  )
}
