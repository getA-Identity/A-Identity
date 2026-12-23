/**
 * A prepared write, shown before the wallet is asked: which contract, which function, every
 * argument, the network, and the most the network fee can be. The browser's version of the
 * repository rule that every write is prepared-or-executed: this is the "prepared" half, and
 * nothing here is signed until the person presses the button under it.
 */
import { WALLET_MAY_REPRICE } from '../../../lib/arc/deploy-copy'
import { formatUnitsExact } from '../../../lib/arc/vault-rules'
import { networkName } from '../../../lib/arc/vault-read'
import type { PreparedTx } from '../../../lib/arc/vault-write'
import { Chip, Mono } from '../stellar/bits'
import { WELL } from '../stellar/look'

export default function PreparedView({ p, decimals, title }: { p: PreparedTx; decimals: number; title?: string }) {
  const native = p.chain.nativeCurrency.decimals
  const feeUsdc = formatUnitsExact(p.maxFeeWei, native)
  return (
    <div className={WELL}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="mr-1 text-[19px] font-semibold tracking-[-0.018em]">{title ?? `Review: ${p.what}`}</h4>
        <Chip tone="muted">Prepared, not signed</Chip>
        {p.chain.testnet ? <Chip tone="muted">{networkName(p.chain)}: test USDC</Chip> : <Chip tone="warn">{networkName(p.chain)}: real USDC</Chip>}
      </div>
      <dl className="mt-5 grid gap-4 text-[16px] leading-relaxed">
        <div>
          <dt className="text-[15px] text-foreground/75">Contract</dt>
          <dd className="mt-0.5 break-all text-foreground">{p.call.contract}</dd>
        </div>
        <div>
          <dt className="text-[15px] text-foreground/75">What it calls</dt>
          <dd className="mt-0.5 font-mono text-[15px] text-foreground">{p.call.function}</dd>
        </div>
        <div>
          <dt className="text-[15px] text-foreground/75">With these values</dt>
          <dd className="mt-1 space-y-1">
            {p.call.args.map((a) => (
              <div key={a.name} className="text-[15px] text-foreground/85">
                <span className="font-mono font-semibold text-foreground">{a.name}</span>: <Mono>{a.value}</Mono>
                {a.note && <span className="text-foreground/75"> ({a.note})</span>}
              </div>
            ))}
          </dd>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-[15px] text-foreground/75">From (pays the fee)</dt>
            <dd className="mt-0.5">
              <Mono>{p.from}</Mono>
            </dd>
          </div>
          <div>
            <dt className="text-[15px] text-foreground/75">Network fee, at most</dt>
            <dd className="mt-0.5 text-foreground">
              {feeUsdc} USDC{' '}
              <span className="text-[15px] text-foreground/75">
                ({p.gas.toLocaleString('en-US')} units of gas, the work the network does, at up to {formatUnitsExact(p.maxFeePerGas, 9)} gwei each. It
                is usually less.)
              </span>
            </dd>
          </div>
        </div>
        {p.predicted && (
          <div>
            <dt className="text-[15px] text-foreground/75">Vault address it should create</dt>
            <dd className="mt-0.5">
              <Mono>{p.predicted}</Mono>{' '}
              <span className="text-[15px] text-foreground/75">(worked out from your account and its next transaction; the network's receipt is what decides)</span>
            </dd>
          </div>
        )}
        <div>
          <dt className="text-[15px] text-foreground/75">Practice run</dt>
          <dd className="mt-0.5 text-[15px] text-foreground/75">
            This call, {((p.data.length - 2) / 2).toLocaleString('en-US')} bytes of data, was tried from your account before this screen, free and with nothing sent:{' '}
            {p.action === 'deploy'
              ? 'the deploy succeeds and installs exactly the build this page carries.'
              : 'the contract accepted it.'}
          </dd>
        </div>
      </dl>
      <p className="mt-5 max-w-[75ch] text-[15px] leading-relaxed text-foreground/75">
        Amounts are in USDC at {decimals} decimals. A-Identity signs nothing. {WALLET_MAY_REPRICE}
      </p>
    </div>
  )
}
