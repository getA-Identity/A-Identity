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
import { ArrowRight, Loader2, X } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { CREATE, NETWORK_CHOICE, TICK_FIRST } from '../../../lib/stellar/owner-copy'
import {
  ownerAction,
  prepareDeployVault,
  signAndSubmitDeploy,
  STEP_LABEL,
  type PreparedDeploy,
} from '../../../lib/stellar/vault'
import { vaultBuildFor } from '../../../lib/stellar/vault-direct'
import { ACCOUNT_ID, CONTRACT_ID, networkWord, stellarChains } from '../../../lib/stellar/vault-read'
import { Button, buttonVariants } from '../../ui/button'
import FailureNotice from './FailureNotice'
import MainnetDisclosure from './MainnetDisclosure'
import type { Receipt } from './TxReceipt'
import { Chip, Mono } from './bits'
import { BLOCK, BLOCK_ABOUT, BLOCK_TITLE, INPUT, INPUT_MONO, LABEL, NOTE, SAY, WELL, moneyWord } from './look'
import { useMainnetAck } from './useMainnetAck'
import { receiptOf, useOwnerRun } from './useOwnerRun'
import type { StellarWalletState } from './useStellarWallet'

type Created = { network: string; contract: string; owner: string; dailyCap: string; perPayment: string; allowlistOn: boolean }

const ABOUT = 'mt-1.5 max-w-[60ch] text-small text-foreground/75'
const TERM = 'text-small text-foreground/75'

export default function DeployVault({
  wallet,
  onReceipt,
  onCreated,
  onClose,
}: {
  wallet: StellarWalletState
  /** Every transaction this section sends is handed up, so its hash outlives a reread. */
  onReceipt: (r: Receipt) => void
  /** Open the new vault in the panel once it exists. */
  onCreated: (network: string, contract: string) => void
  /** Put the section away. What it holds (a review, a vault just created) is kept. */
  onClose?: () => void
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
  const spin = (key: string) => busy === key && <Loader2 size={16} className="animate-spin" aria-hidden="true" />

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
      setInvalid(CREATE.receiverInvalid)
      return
    }
    setInvalid(null)
    const c = created
    void run('allow', async (onStep) => {
      const r = await ownerAction({ network: c.network, contract: c.contract, source: c.owner, action: 'set_allowed', args: { payee: who, allowed: true }, transport: 'direct', onStep })
      onReceipt(receiptOf(r.outcome === 'settled' ? 'Receiver approved' : 'Approving a receiver', c.network, r))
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
      onReceipt(receiptOf(r.outcome === 'settled' ? 'Approved list switched on' : 'Switching the approved list on', c.network, r))
      if (r.outcome === 'settled') setCreated({ ...c, allowlistOn: true })
      return r
    })
  }

  return (
    <section aria-label="Create a vault" className={BLOCK}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 flex-1 basis-[320px]">
          <h2 className={BLOCK_TITLE}>{CREATE.title}</h2>
          <p className={BLOCK_ABOUT}>{CREATE.about}</p>
        </div>
        {onClose && (
          <Button variant="ghost" onClick={onClose}>
            <X size={17} aria-hidden="true" /> Close
          </Button>
        )}
      </div>

      <div className="mt-6 space-y-5">
        {!created && (
          <div role="group" aria-label="Which money the vault holds" className="inline-flex rounded-full bg-foreground/[0.07] p-1">
            {chains.map((c) => (
              <button
                key={c.caip2}
                type="button"
                onClick={() => pickNetwork(c.caip2)}
                aria-pressed={network === c.caip2}
                disabled={busy !== null}
                className={cn(
                  'min-h-11 cursor-pointer rounded-full px-5 text-small font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default',
                  network === c.caip2 ? 'bg-foreground text-background' : 'text-foreground/80 hover:bg-foreground/[0.07]',
                )}
              >
                {c.testnet ? NETWORK_CHOICE.test : NETWORK_CHOICE.real}
              </button>
            ))}
          </div>
        )}

        {build?.realMoney && <MainnetDisclosure id="stellar-mainnet-ack-deploy" />}

        {!open && (
          <p role="status" className={NOTE.careful}>
            {build?.newVaultClosedReason ?? 'New vaults are not open on this network.'}
          </p>
        )}

        {!owner && !created && <p className={SAY}>{CREATE.connectFirst}</p>}

        {owner && !created && !review && (
          <form onSubmit={prepare} className="grid gap-x-5 gap-y-6 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <div className={LABEL}>{CREATE.ownerLabel}</div>
              <div className="mt-1.5">
                <Mono>{owner}</Mono>
              </div>
              <p className={ABOUT}>{CREATE.ownerAbout}</p>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="deploy-operator" className={LABEL}>
                {CREATE.agentLabel}
              </label>
              <input
                id="deploy-operator"
                type="text"
                spellCheck={false}
                autoComplete="off"
                value={operator}
                onChange={(e) => setOperator(e.target.value)}
                placeholder="G..."
                aria-describedby="deploy-operator-about"
                className={INPUT_MONO}
              />
              <p id="deploy-operator-about" className={ABOUT}>
                {CREATE.agentAbout}
              </p>
            </div>
            <div>
              <label htmlFor="deploy-cap" className={LABEL}>
                Daily limit ({sym}
                {limits ? `, at most ${limits.dailyCap}` : ', above 0'})
              </label>
              <input id="deploy-cap" inputMode="decimal" autoComplete="off" value={dailyCap} onChange={(e) => setDailyCap(e.target.value)} className={INPUT} />
            </div>
            <div>
              <label htmlFor="deploy-pay" className={LABEL}>
                Largest single payment ({sym}
                {limits ? `, at most ${limits.perPayment}` : ', above 0'})
              </label>
              <input id="deploy-pay" inputMode="decimal" autoComplete="off" value={perPayment} onChange={(e) => setPerPayment(e.target.value)} className={INPUT} />
            </div>
            {limits && <p className={`${NOTE.careful} sm:col-span-2`}>{CREATE.realLimits(limits.dailyCap, limits.perPayment, sym)}</p>}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3 sm:col-span-2">
              <button type="submit" disabled={!open || needsTick || busy !== null} className={buttonVariants({ variant: 'inverse' })}>
                {spin('prepare')}
                {label(CREATE.check, 'prepare')}
                {busy !== 'prepare' && <ArrowRight size={17} aria-hidden="true" />}
              </button>
              <span className="max-w-[46ch] text-small text-foreground/75">{open && needsTick ? TICK_FIRST : 'Nothing is signed yet: the next screen shows what your wallet will be asked.'}</span>
            </div>
            <p data-dev className="text-small text-foreground/75 sm:col-span-2">
              For developers: the vault holds {sym} ({build?.token ? <Mono>{build.token.address}</Mono> : 'no token is recorded for this network'}) on
              Stellar {networkWord(network)}
              {build?.newVaultVersion ? `, and runs contract build ${build.newVaultVersion}` : ''}. The transaction is built in this browser, simulated
              on a public Stellar RPC and sent there.
            </p>
          </form>
        )}

        {review && (
          <div className={WELL}>
            <h3 className="text-sub font-semibold">{CREATE.reviewTitle}</h3>
            <dl className="mt-5 grid gap-5 text-body sm:grid-cols-2">
              <div className="sm:col-span-2">
                <dt className={TERM}>The vault will be created at</dt>
                <dd className="mt-0.5">
                  <Mono>{review.contract}</Mono>
                </dd>
              </div>
              <div>
                <dt className={TERM}>Network</dt>
                <dd className="mt-0.5 flex flex-wrap items-center gap-2 text-foreground">
                  Stellar, {moneyWord(review.input.network)}
                  {vaultBuildFor(review.input.network)?.realMoney && <Chip tone="warn">Real money</Chip>}
                </dd>
              </div>
              <div>
                <dt className={TERM}>Network fee, paid by your account</dt>
                <dd className="mt-0.5 text-foreground">{review.feeXlm} XLM</dd>
              </div>
              <div>
                <dt className={TERM}>Daily limit</dt>
                <dd className="mt-0.5 tabular-nums text-foreground">
                  {review.input.dailyCap} {review.tokenSymbol}
                </dd>
              </div>
              <div>
                <dt className={TERM}>Largest single payment</dt>
                <dd className="mt-0.5 tabular-nums text-foreground">
                  {review.input.perPayment} {review.tokenSymbol}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className={TERM}>Agent's key</dt>
                <dd className="mt-0.5">
                  <Mono>{review.input.operator}</Mono>
                </dd>
              </div>
            </dl>
            <p data-dev className="mt-4 text-small text-foreground/75">
              For developers: contract build {review.version}.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-2">
              <Button onClick={sign} disabled={busy !== null}>
                {spin('deploy')}
                {label(CREATE.confirm, 'deploy')}
              </Button>
              <Button variant="ghost" onClick={() => setReview(null)} disabled={busy !== null}>
                Cancel
              </Button>
            </div>
            <p className="mt-3 text-small text-foreground/75">{CREATE.walletShows}</p>
          </div>
        )}

        {waiting && !created && (
          <p role="status" className={NOTE.careful}>
            Your wallet signed it and it was sent, but the network had not confirmed it when this page stopped waiting, so no vault is shown as
            created. The receipt below keeps checking. Do not sign it again. Once the receipt shows it confirmed, the vault is at{' '}
            <Mono>{waiting.contract}</Mono> on Stellar, {moneyWord(waiting.network)}: paste that address into the box under Read another vault to open it.
          </p>
        )}

        {created && (
          <div className="rounded-card bg-ok/10 p-5 sm:p-6">
            <h3 className="text-sub font-semibold">Your vault exists on Stellar, {moneyWord(created.network)}</h3>
            <div className="mt-1.5">
              <Mono>{created.contract}</Mono>
            </div>
            <p className="mt-4 max-w-[70ch] text-body text-foreground/80">{CREATE.next(sym)}</p>
            <form onSubmit={allow} className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <div className="min-w-0">
                <label htmlFor="deploy-payee" className={LABEL}>
                  {CREATE.receiverLabel}
                </label>
                <input
                  id="deploy-payee"
                  type="text"
                  spellCheck={false}
                  autoComplete="off"
                  value={payee}
                  onChange={(e) => setPayee(e.target.value)}
                  placeholder="G... or C..."
                  className={INPUT_MONO}
                />
              </div>
              <Button type="submit" variant="inverse" disabled={busy !== null} className="min-h-[52px]">
                {spin('allow')}
                {label(CREATE.approve, 'allow')}
              </Button>
            </form>
            {allowedPayees.length > 0 && (
              <ul className="mt-4 space-y-2" aria-label="Approved receivers">
                {allowedPayees.map((p) => (
                  <li key={p} className="flex flex-wrap items-center gap-2">
                    <Chip tone="ok">Approved</Chip>
                    <Mono>{p}</Mono>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-6 flex flex-wrap items-center gap-2">
              {created.allowlistOn ? (
                <Chip tone="ok">{CREATE.listIsOn}</Chip>
              ) : (
                <Button variant="secondary" onClick={enforce} disabled={busy !== null || allowedPayees.length === 0}>
                  {spin('enforce')}
                  {label(CREATE.listOn, 'enforce')}
                </Button>
              )}
              <Button onClick={() => onCreated(created.network, created.contract)}>
                {CREATE.open} <ArrowRight size={17} aria-hidden="true" />
              </Button>
            </div>
            {!created.allowlistOn && allowedPayees.length === 0 && <p className="mt-3 text-small text-foreground/75">{CREATE.listNeedsOne}</p>}
            <p data-dev className="mt-4 text-small text-foreground/75">
              For developers: approving a receiver is the vault's own set_allowed, and switching the list on is its set_policy. Both are built in
              this browser and sent straight to a public Stellar RPC.
            </p>
          </div>
        )}

        {invalid && (
          <p role="alert" className="text-small font-medium text-danger">
            {invalid}
          </p>
        )}
        {failure && <FailureNotice failure={failure} owner={owner ?? undefined} network={network} />}
      </div>
    </section>
  )
}
