/**
 * Create your own vault, from your own wallet.
 *
 * The connected account is the vault's owner, the transaction's source and its fee payer: no
 * key of ours is involved and our backend is not in the path. The transaction is built in
 * this browser from the network's current contract build, simulated on a public RPC, shown
 * with its fee and the address it will create, and only then handed to the wallet. After it
 * lands, the owner can put a payee on the allowlist and switch the allowlist on, with the
 * contract's own set_allowed and set_policy.
 *
 * The network switch starts on testnet. On mainnet the disclosure has to be ticked first,
 * the limits are coded (the build table carries them), and while no current build is
 * uploaded there the button is disabled with the one sentence that says why.
 */
import { useState, type FormEvent } from 'react'
import { Loader2, PlusCircle } from 'lucide-react'
import {
  ownerAction,
  prepareDeployVault,
  signAndSubmitDeploy,
  STEP_LABEL,
  type PreparedDeploy,
} from '../../../lib/stellar/vault'
import { vaultBuildFor } from '../../../lib/stellar/vault-direct'
import { ACCOUNT_ID, CONTRACT_ID, networkWord, stellarChains } from '../../../lib/stellar/vault-read'
import FailureNotice from './FailureNotice'
import MainnetDisclosure from './MainnetDisclosure'
import type { Receipt } from './TxReceipt'
import { Chip, Mono } from './bits'
import { useMainnetAck } from './useMainnetAck'
import { receiptOf, useOwnerRun } from './useOwnerRun'
import type { StellarWalletState } from './useStellarWallet'

const INPUT =
  'mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-ring'
const LABEL = 'text-[11px] font-semibold text-foreground/65'
const BTN =
  'inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'
const BTN_QUIET =
  'inline-flex items-center gap-1.5 rounded-full border border-border px-4 py-2 text-sm font-semibold text-foreground hover:bg-foreground/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'

type Created = { network: string; contract: string; owner: string; dailyCap: string; perPayment: string; allowlistOn: boolean }

export default function DeployVault({
  wallet,
  onReceipt,
  onCreated,
}: {
  wallet: StellarWalletState
  /** Every transaction this section sends is handed up, so its hash outlives a reread. */
  onReceipt: (r: Receipt) => void
  /** Open the new vault in the panel once it exists. */
  onCreated: (network: string, contract: string) => void
}) {
  const chains = stellarChains()
  // Testnet first: stellarChains() sorts it first, and the switch never starts on real money.
  const [network, setNetwork] = useState<string>(chains.find((c) => c.testnet)?.caip2 ?? chains[0]?.caip2 ?? '')
  const build = vaultBuildFor(network)
  const limits = build?.newVaultLimits ?? null
  const sym = build?.token?.symbol ?? 'USDC'
  const [operator, setOperator] = useState('')
  const [dailyCap, setDailyCap] = useState('1')
  const [perPayment, setPerPayment] = useState('0.25')
  const [review, setReview] = useState<PreparedDeploy | null>(null)
  const [created, setCreated] = useState<Created | null>(null)
  /** A deploy that was sent and has no ledger yet: not a vault until the network says so. */
  const [waiting, setWaiting] = useState<{ network: string; contract: string } | null>(null)
  const [payee, setPayee] = useState('')
  const [allowedPayees, setAllowedPayees] = useState<string[]>([])
  const [invalid, setInvalid] = useState<string | null>(null)
  const ticked = useMainnetAck()
  const { busy, step, failure, setFailure, run } = useOwnerRun()

  const owner = wallet.signer?.address ?? null
  const open = Boolean(build?.newVaultWasmHash)
  const needsTick = Boolean(build?.realMoney) && !ticked
  const label = (idle: string, key: string) => (busy === key ? `${step ? STEP_LABEL[step] : 'Working'}...` : idle)

  const pickNetwork = (next: string) => {
    setNetwork(next)
    setReview(null)
    setFailure(null)
    setInvalid(null)
  }

  const prepare = (e: FormEvent) => {
    e.preventDefault()
    if (!owner) return
    setInvalid(null)
    setReview(null)
    void run('prepare', async (onStep) => {
      const p = await prepareDeployVault({ network, owner, operator: operator.trim(), dailyCap: dailyCap.trim(), perPayment: perPayment.trim() }, onStep)
      setReview(p)
      return p
    })
  }

  const sign = () => {
    if (!review) return
    const p = review
    void run('deploy', async (onStep) => {
      const r = await signAndSubmitDeploy(p, onStep)
      onReceipt(receiptOf(r.outcome === 'settled' ? 'Vault created' : 'Vault creation', p.input.network, r))
      setReview(null)
      // Only a ledger makes it a vault. A transaction that is still pending is shown as
      // pending, with the address it would create, and nothing is drawn as existing.
      if (r.outcome !== 'settled') {
        setWaiting({ network: p.input.network, contract: p.contract })
        return r
      }
      setWaiting(null)
      setCreated({ network: p.input.network, contract: p.contract, owner: p.input.owner, dailyCap: p.input.dailyCap, perPayment: p.input.perPayment, allowlistOn: false })
      setAllowedPayees([])
      return r
    })
  }

  const allow = (e: FormEvent) => {
    e.preventDefault()
    if (!created) return
    const who = payee.trim()
    if (!ACCOUNT_ID.test(who) && !CONTRACT_ID.test(who)) {
      setInvalid('A payee is a Stellar account (it starts with G) or a contract (it starts with C), 56 characters long.')
      return
    }
    setInvalid(null)
    const c = created
    void run('allow', async (onStep) => {
      const r = await ownerAction({ network: c.network, contract: c.contract, source: c.owner, action: 'set_allowed', args: { payee: who, allowed: true }, transport: 'direct', onStep })
      onReceipt(receiptOf(r.outcome === 'settled' ? 'Payee allowed' : 'Allowing a payee', c.network, r))
      // The payee is listed as allowed only once the ledger has the call.
      if (r.outcome !== 'settled') return r
      setAllowedPayees((list) => (list.includes(who) ? list : [...list, who]))
      setPayee('')
      return r
    })
  }

  const enforce = () => {
    if (!created) return
    const c = created
    void run('enforce', async (onStep) => {
      const r = await ownerAction({
        network: c.network,
        contract: c.contract,
        source: c.owner,
        action: 'set_policy',
        args: { dailyCapUsd: Number(c.dailyCap), autoApproveUsd: Number(c.perPayment), allowlistEnabled: true },
        transport: 'direct',
        onStep,
      })
      onReceipt(receiptOf(r.outcome === 'settled' ? 'Allowlist switched on' : 'Switching the allowlist on', c.network, r))
      if (r.outcome === 'settled') setCreated({ ...c, allowlistOn: true })
      return r
    })
  }

  return (
    <section aria-label="Create a vault" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">Create your own vault</h2>
        <div role="group" aria-label="Network" className="inline-flex rounded-full border border-border p-0.5">
          {chains.map((c) => (
            <button
              key={c.caip2}
              type="button"
              onClick={() => pickNetwork(c.caip2)}
              aria-pressed={network === c.caip2}
              className={`rounded-full px-3 py-1 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                network === c.caip2 ? 'bg-accent text-white' : 'text-foreground/70 hover:bg-foreground/[0.05]'
              }`}
            >
              {c.testnet ? 'Testnet' : 'Mainnet'}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-xs text-foreground/65">
        Your wallet's own account creates the vault, pays the network fee and becomes its owner. We hold no key for it, and the
        transaction goes from this browser straight to a public Stellar RPC.
      </p>

      <div className="mt-3 space-y-3">
        {build?.realMoney && <MainnetDisclosure id="stellar-mainnet-ack-deploy" />}

        {!open && (
          <p className="rounded-xl border border-warn/30 bg-warn/10 px-3 py-2 text-sm text-foreground/85">
            {build?.newVaultClosedReason ?? 'New vaults are not open on this network.'}
          </p>
        )}

        {!owner && <p className="text-sm text-foreground/70">Connect a Stellar wallet above first. Its account will own the vault.</p>}

        {owner && (
          <form onSubmit={prepare} className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <div className={LABEL}>Owner (your connected account)</div>
              <div className="mt-1">
                <Mono>{owner}</Mono>
              </div>
              <p className="mt-1 text-[11px] text-foreground/60">
                The owner sets the limits, freezes and withdraws. It can never be changed after the vault is created.
              </p>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="deploy-operator" className={LABEL}>
                Agent key (the account your agent signs payments with)
              </label>
              <input
                id="deploy-operator"
                spellCheck={false}
                autoComplete="off"
                value={operator}
                onChange={(e) => setOperator(e.target.value)}
                placeholder="G..."
                className={`${INPUT} font-mono text-xs`}
              />
              <p className="mt-1 text-[11px] text-foreground/60">
                This key can only pay, and only inside the limits below. It cannot change a limit, unfreeze the vault or withdraw. It
                must be a different account from yours.
              </p>
            </div>
            <div>
              <label htmlFor="deploy-cap" className={LABEL}>
                Daily cap ({sym}{limits ? `, at most ${limits.dailyCap}` : ', above 0'})
              </label>
              <input id="deploy-cap" inputMode="decimal" value={dailyCap} onChange={(e) => setDailyCap(e.target.value)} className={INPUT} />
            </div>
            <div>
              <label htmlFor="deploy-pay" className={LABEL}>
                Largest single payment ({sym}{limits ? `, at most ${limits.perPayment}` : ', above 0'})
              </label>
              <input id="deploy-pay" inputMode="decimal" value={perPayment} onChange={(e) => setPerPayment(e.target.value)} className={INPUT} />
            </div>
            <p className="text-xs text-foreground/65 sm:col-span-2">
              The vault holds {sym} ({build?.token ? <Mono>{build.token.address}</Mono> : 'no token is recorded for this network'}) on
              Stellar {networkWord(network)}
              {build?.newVaultVersion ? `, and runs contract build ${build.newVaultVersion}` : ''}.
              {limits ? ` On mainnet this page creates vaults with at most ${limits.dailyCap} ${sym} a day and ${limits.perPayment} ${sym} a payment.` : ''}
            </p>
            <div className="sm:col-span-2">
              <button type="submit" disabled={!open || needsTick || busy !== null} className={BTN_QUIET}>
                {busy === 'prepare' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <PlusCircle size={14} aria-hidden="true" />}
                {label('Check and show the fee', 'prepare')}
              </button>
              {open && needsTick && <span className="ml-2 text-xs text-foreground/60">Tick the box above first.</span>}
            </div>
          </form>
        )}

        {review && (
          <div className="rounded-xl border border-accent/35 bg-accent/[0.05] p-3 text-sm">
            <div className="font-semibold text-foreground">Review before your wallet opens</div>
            <dl className="mt-2 grid gap-2 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <dt className={LABEL}>The vault will be created at</dt>
                <dd>
                  <Mono>{review.contract}</Mono>
                </dd>
              </div>
              <div>
                <dt className={LABEL}>Network</dt>
                <dd className="flex items-center gap-1.5 text-foreground">
                  Stellar {networkWord(review.input.network)}
                  {vaultBuildFor(review.input.network)?.realMoney && <Chip tone="warn">Real money</Chip>}
                </dd>
              </div>
              <div>
                <dt className={LABEL}>Network fee, paid by your account</dt>
                <dd className="text-foreground">{review.feeXlm} XLM</dd>
              </div>
              <div>
                <dt className={LABEL}>Daily cap / largest single payment</dt>
                <dd className="text-foreground">
                  {review.input.dailyCap} {review.tokenSymbol} / {review.input.perPayment} {review.tokenSymbol}
                </dd>
              </div>
              <div>
                <dt className={LABEL}>Contract build</dt>
                <dd className="text-foreground">{review.version}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className={LABEL}>Agent key</dt>
                <dd>
                  <Mono>{review.input.operator}</Mono>
                </dd>
              </div>
            </dl>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" onClick={sign} disabled={busy !== null} className={BTN}>
                {busy === 'deploy' && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                {label('Create the vault in my wallet', 'deploy')}
              </button>
              <button type="button" onClick={() => setReview(null)} disabled={busy !== null} className={BTN_QUIET}>
                Cancel
              </button>
              <span className="text-xs text-foreground/60">Your wallet shows the same call and fee before anything is signed.</span>
            </div>
          </div>
        )}

        {waiting && !created && (
          <p className="rounded-xl border border-warn/30 bg-warn/10 px-3 py-2 text-sm text-foreground/85">
            The transaction was sent and had no ledger when this page stopped waiting, so no vault is shown as created. The receipt below keeps checking. Do
            not sign it again. Once the receipt shows a ledger, the vault is at <Mono>{waiting.contract}</Mono> on Stellar{' '}
            {networkWord(waiting.network)}: paste that address into the picker above to open it.
          </p>
        )}

        {created && (
          <div className="rounded-xl border border-ok/35 bg-ok/[0.06] p-3 text-sm">
            <div className="font-semibold text-foreground">Your vault exists on Stellar {networkWord(created.network)}</div>
            <div className="mt-1">
              <Mono>{created.contract}</Mono>
            </div>
            <p className="mt-2 text-xs text-foreground/75">
              Next, the allowlist. Add each payee the agent may pay, then switch the allowlist on. Until it is on, the agent key can pay
              any address inside the two limits. The vault holds nothing yet: send it {sym} from your wallet when you are ready.
            </p>
            <form onSubmit={allow} className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <div className="min-w-0">
                <label htmlFor="deploy-payee" className={LABEL}>
                  Payee to allow (set_allowed)
                </label>
                <input
                  id="deploy-payee"
                  spellCheck={false}
                  autoComplete="off"
                  value={payee}
                  onChange={(e) => setPayee(e.target.value)}
                  placeholder="G... or C..."
                  className={`${INPUT} font-mono text-xs`}
                />
              </div>
              <button type="submit" disabled={busy !== null} className={BTN_QUIET}>
                {busy === 'allow' && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                {label('Allow this payee', 'allow')}
              </button>
            </form>
            {allowedPayees.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs text-foreground/75">
                {allowedPayees.map((p) => (
                  <li key={p} className="flex flex-wrap items-center gap-1.5">
                    <Chip tone="ok">Allowed</Chip>
                    <Mono>{p}</Mono>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {created.allowlistOn ? (
                <Chip tone="ok">Allowlist is on</Chip>
              ) : (
                <button type="button" onClick={enforce} disabled={busy !== null || allowedPayees.length === 0} className={BTN_QUIET}>
                  {busy === 'enforce' && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                  {label('Switch the allowlist on (set_policy)', 'enforce')}
                </button>
              )}
              <button type="button" onClick={() => onCreated(created.network, created.contract)} className={BTN}>
                Open this vault in the panel
              </button>
            </div>
            {!created.allowlistOn && allowedPayees.length === 0 && (
              <p className="mt-1 text-[11px] text-foreground/60">Allow at least one payee first: an allowlist with nobody on it refuses every payment.</p>
            )}
          </div>
        )}

        {invalid && (
          <p role="alert" className="text-xs font-semibold text-danger">
            {invalid}
          </p>
        )}
        {failure && <FailureNotice failure={failure} owner={owner ?? undefined} network={network} />}
      </div>
    </section>
  )
}
