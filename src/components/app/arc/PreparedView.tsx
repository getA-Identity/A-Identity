/**
 * A prepared write, shown before the wallet is asked: which contract, which function, every
 * argument, the network, and the most the network fee can be. The browser's version of the
 * repository rule that every write is prepared-or-executed: this is the "prepared" half, and
 * nothing here is signed until the person presses the button under it.
 */
import { WALLET_MAY_REPRICE } from '../../../lib/arc/deploy-copy'
import { formatUnitsExact } from '../../../lib/arc/vault-rules'
import type { PreparedTx } from '../../../lib/arc/vault-write'
import { Chip, Mono } from '../stellar/bits'
import { WELL } from '../stellar/look'

export default function PreparedView({ p, decimals, title }: { p: PreparedTx; decimals: number; title?: string }) {
  const native = p.chain.nativeCurrency.decimals
  const feeUsdc = formatUnitsExact(p.maxFeeWei, native)
  return (
    <div className={WELL}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="mr-1 text-sub font-semibold">{title ?? `Review: ${p.what}`}</h4>
        <Chip tone="muted">Prepared, not signed</Chip>
        {p.chain.testnet ? <Chip tone="muted">Test money</Chip> : <Chip tone="warn">Real money</Chip>}
      </div>
      <dl className="mt-5 grid gap-4 text-body">
        <div>
          <dt className="text-small text-foreground/75">Sent to</dt>
          <dd className="mt-0.5 break-all text-foreground">{p.call.contract}</dd>
        </div>
        <div>
          <dt className="text-small text-foreground/75">What it asks for</dt>
          <dd className="mt-0.5 font-mono text-small text-foreground">{p.call.function}</dd>
        </div>
        <div>
          <dt className="text-small text-foreground/75">With these values</dt>
          <dd className="mt-1 space-y-1">
            {p.call.args.map((a) => (
              <div key={a.name} className="text-small text-foreground/85">
                <span className="font-mono font-semibold text-foreground">{a.name}</span>: <Mono>{a.value}</Mono>
                {a.note && <span className="text-foreground/75"> ({a.note})</span>}
              </div>
            ))}
          </dd>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-small text-foreground/75">From (pays the fee)</dt>
            <dd className="mt-0.5">
              <Mono>{p.from}</Mono>
            </dd>
          </div>
          <div>
            <dt className="text-small text-foreground/75">Network fee, at most</dt>
            <dd className="mt-0.5 text-foreground">
              {feeUsdc} USDC{' '}
              <span className="text-small text-foreground/75">
                (your wallet may show it as {p.gas.toLocaleString('en-US')} units at up to {formatUnitsExact(p.maxFeePerGas, 9)} gwei each. It is usually less.)
              </span>
            </dd>
          </div>
        </div>
        {p.predicted && (
          <div>
            <dt className="text-small text-foreground/75">Vault address it should create</dt>
            <dd className="mt-0.5">
              <Mono>{p.predicted}</Mono>{' '}
              <span className="text-small text-foreground/75">(worked out from your account; the network's receipt is what decides)</span>
            </dd>
          </div>
        )}
        <div>
          <dt className="text-small text-foreground/75">Practice run</dt>
          <dd className="mt-0.5 text-small text-foreground/75">
            This was tried from your account before this screen, free and with nothing sent:{' '}
            {p.action === 'deploy'
              ? 'it works, and it sets up exactly the vault this page carries.' : 'the vault accepted it.'}
          </dd>
        </div>
      </dl>
      <p className="mt-5 max-w-[75ch] text-small text-foreground/75">
        Your wallet may show amounts with {decimals} more digits: 1 USDC is then 1 and {decimals} zeros. A-Identity signs nothing. {WALLET_MAY_REPRICE}
      </p>
    </div>
  )
}
