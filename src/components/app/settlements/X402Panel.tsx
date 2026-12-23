import { useState } from 'react'
import { encodeFunctionData, toHex } from 'viem'
import { ExternalLink } from 'lucide-react'

import { apiFetch } from '../../../lib/api'
import { Button } from '../../ui/button'
import { CHAIN_BY_ID } from '../../../lib/chains'
import { Notice } from '../../site/Notice'
import { payStepLabel, useEvmPayer } from '../wallet/PayWallet'
import { DemoError, DemoPanel, DemoRow } from './DemoPanel'

const ARC = CHAIN_BY_ID.arc

const ERC20_TRANSFER = [
  {
    type: 'function',
    name: 'transfer',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ type: 'bool' }],
  },
] as const

type Accepts = {
  asset: string
  assetSymbol: string
  decimals: number
  maxAmountRequired: string
  payTo: string
  description: string
  nonce?: string
}
type Resource = {
  paid: boolean
  tx: string
  explorerUrl: string
  resource: { title: string; arcBlock: string | null; chainId: number; servedAt: string }
}

type Phase = 'idle' | 'quoting' | 'wallet' | 'paying' | 'verifying' | 'done' | 'error'

export default function X402Panel() {
  const payer = useEvmPayer()
  const [req, setReq] = useState<Accepts | null>(null)
  const [resource, setResource] = useState<Resource | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)
  const [tx, setTx] = useState<string | null>(null)

  const priceUsdc = req ? Number(req.maxAmountRequired) / 10 ** req.decimals : 0.001

  const call = async () => {
    setError(null)
    setResource(null)
    setTx(null)
    try {
      // 1. Unpaid request -> expect 402 with payment requirements.
      setPhase('quoting')
      const quote = await apiFetch('/api/x402/data') // retries through a cold start; 402 is the expected quote
      if (quote.status === 501) throw new Error('x402 is not configured on the server.')
      if (quote.status !== 402) throw new Error(`Unexpected response: HTTP ${quote.status}`)
      const reqs = (await quote.json()) as { accepts: Accepts[]; nonce?: string }
      const accepts = reqs.accepts?.[0]
      if (!accepts) throw new Error('No payment requirements returned.')
      // The server binds this redemption to a fresh single-use nonce; echo it back.
      const nonce = reqs.nonce ?? accepts.nonce
      setReq(accepts)

      // 2. The wallet: chosen, connected and on Arc (added first if it has never seen Arc),
      //    so the USDC transfer cannot land on another chain.
      setPhase('wallet')
      const { provider: eth, from } = await payer.prepare(ARC)
      setPhase('paying')
      const data = encodeFunctionData({
        abi: ERC20_TRANSFER,
        functionName: 'transfer',
        args: [accepts.payTo as `0x${string}`, BigInt(accepts.maxAmountRequired)],
      })
      const txHash = (await eth.request({
        method: 'eth_sendTransaction',
        params: [{ from, to: accepts.asset, data }],
      })) as string
      setTx(txHash)

      // 2b. Prove control of the paying wallet by signing the (nonce, payer) challenge.
      //     The server binds the redemption to this signature AND to the on-chain sender,
      //     so only the wallet that actually paid can unlock it, a front-runner who only
      //     scraped the tx hash off the public chain cannot.
      let paySig: string | null = null
      if (nonce) {
        const authMessage =
          `A-Identity x402 payment authorization\nResource: /api/x402/data\nNonce: ${nonce}\nPayer: ${from.toLowerCase()}`
        paySig = (await eth.request({
          method: 'personal_sign',
          params: [toHex(authMessage), from],
        })) as string
      }

      // 3. Retry with the payment proof until the server verifies it on-chain.
      setPhase('verifying')
      let paid: Resource | null = null
      for (let i = 0; i < 20; i++) {
        const pr = await apiFetch('/api/x402/data', {
          headers: {
            'X-Payment': txHash,
            ...(nonce ? { 'X-Payment-Nonce': nonce } : {}),
            ...(paySig ? { 'X-Payment-Payer': from, 'X-Payment-Sig': paySig } : {}),
          },
          retries: 0, // this loop already retries; don't double-retry inside apiFetch
        })
        if (pr.status === 200) {
          paid = (await pr.json()) as Resource
          break
        }
        await new Promise((r) => setTimeout(r, 2000))
      }
      if (!paid) throw new Error('Payment not verified yet. Give it a moment and try again.')
      setResource(paid)
      setPhase('done')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'x402 call failed')
      setPhase('error')
    }
  }

  const busy = phase === 'quoting' || phase === 'wallet' || phase === 'paying' || phase === 'verifying'
  const label =
    phase === 'quoting'
      ? 'Getting quote...'
      : phase === 'wallet'
        ? payStepLabel(payer.step, ARC.shortName, payer.wallet?.name)
      : phase === 'paying'
        ? 'Confirm in your wallet...'
        : phase === 'verifying'
          ? 'Verifying payment on Arc...'
          : `Pay ${priceUsdc} USDC and call`

  return (
    <DemoPanel
      title="Pay for one call of an API (x402)"
      says={`The server asks for ${priceUsdc} USDC, you pay it from your own wallet, it finds the payment on the chain and answers.`}
      more={
        <p>
          A real HTTP 402 rail: the server asks for payment, you pay USDC on Arc, it verifies on-chain and serves. One
          payment unlocks one call.
        </p>
      }
    >
      <DemoRow>
        <Button type="button" variant="inverse" onClick={call} disabled={busy} className="min-h-12 whitespace-normal">
          {label}
        </Button>
      </DemoRow>
      {/* Which wallet pays, always visible, with a way to change it. Arc is added to the
          wallet automatically, so there is no network to set up by hand. */}
      <p className="mt-3 text-[15px] text-foreground/75">
        {payer.wallet ? (
          <>
            Pays from <span className="font-medium text-foreground">{payer.wallet.name}</span> on {ARC.shortName}.{' '}
            <button type="button" onClick={payer.change} disabled={busy} className="cursor-pointer font-medium text-accent underline underline-offset-4 disabled:opacity-50 dark:text-[#b79cff]">
              Change
            </button>
          </>
        ) : (
          `You pick the wallet when you pay. ${ARC.shortName} is added to it automatically.`
        )}
      </p>
      {payer.picker}

      {/* The 402 is the whole point: said on the screen, so the red "402" a browser writes to
          its console reads as intended and not as a fault. */}
      {req && phase !== 'done' && (
        <Notice role="status" title="The server asked for payment (HTTP 402)." className="mt-5">
          That is the rail working, not an error. Pay {priceUsdc} USDC on Arc to{' '}
          <span className="font-mono text-[15px]">
            {req.payTo.slice(0, 8)}...{req.payTo.slice(-4)}
          </span>{' '}
          and the call unlocks.
        </Notice>
      )}

      {tx && phase === 'verifying' && <p role="status" className="mt-3 font-mono text-sm text-foreground/75">paid tx {tx.slice(0, 12)}..., verifying on Arc</p>}
      {error && <DemoError>{error}</DemoError>}

      {resource && (
        <Notice tone="good" role="status" title="Paid, and answered." className="mt-5">
          <p>{resource.resource.title}</p>
          <p>Live Arc block: #{resource.resource.arcBlock ?? 'n/a'}</p>
          <a href={resource.explorerUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-9 items-center gap-1.5 font-medium text-accent underline-offset-4 hover:underline dark:text-[#b79cff]">
            View the payment on the explorer <ExternalLink size={14} aria-hidden="true" />
          </a>
        </Notice>
      )}
    </DemoPanel>
  )
}
