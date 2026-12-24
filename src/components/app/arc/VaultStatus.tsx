/**
 * One Arc vault's live state, owner's question first.
 *
 * The ink block answers "what can my agent do right now?" in one sentence, from the same block as
 * every value around it, and the State chip reads the same answer, so the two cannot disagree. It
 * also says how much is in the vault, how much of today's limit is spent, who owns it and when all
 * of that was read. Under it stand the things that need a sentence: what is wrong with this vault,
 * if anything, then whatever the page puts there (`children`: approvals, the owner's controls,
 * funding), the rules in words, and the contract's own identity, including whether its code is the
 * build this page deploys.
 *
 * A session key with no expiry is shown as a danger, never as a neutral "none": the vault's
 * promise is a key bounded in time, and an unbounded one breaks it.
 *
 * A contract can answer any uint256 for a time, so every date goes through readableDate first, and
 * one that no date can hold is shown as the raw number it is.
 */
import { useState, type FormEvent, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { isAddress } from 'viem'
import type { Chain } from '../../../lib/chains'
import { AGENT_SPEND_POLICY_COMPILER, AGENT_SPEND_POLICY_SOURCE_SHA256 } from '../../../lib/contracts/agent-spend-policy'
import { OURS_LABEL } from '../../../lib/arc/known-vaults'
import { earlierBuildLine, NAMES_OUR_KEY, NAMES_RETIRED_KEY, operatorRetiredLine, retiredKeyOf } from '../../../lib/arc/ours'
import {
  addressUrl,
  localDateTime,
  networkName,
  readAllowed,
  usdcOf,
  utcDateTime,
  viewerTimeZone,
  type VaultSnapshot,
} from '../../../lib/arc/vault-read'
import { REVOKED_SESSION_EXPIRY, ZERO_ADDRESS, formatUnitsExact, readableDate, relativeSeconds, sameAddress, vaultHeadline } from '../../../lib/arc/vault-rules'
import { Fold, Folds } from '../../site/Fold'
import { Button } from '../../ui/button'
import { Chip, CopyButton, Field, Group, Mono, Out, Rows } from '../stellar/bits'
import { INPUT_MONO, LABEL, NOTE, keyFigure, shareOf } from '../stellar/look'
import VaultReading from '../stellar/VaultReading'
import ReadStamp from './ReadStamp'

function Explorer({ href }: { href: string | null }) {
  return href ? <Out href={href}>Public record</Out> : null
}

/** When the agent's key ends, as one short value. The row further down says what it means. */
function keyEnds(v: VaultSnapshot): string {
  if (v.sessionKeyExpiry === 0n) return 'Never'
  if (v.sessionKeyExpiry === REVOKED_SESSION_EXPIRY) return 'Revoked'
  if (readableDate(v.sessionKeyExpiry) === null) return 'Unreadable'
  return v.expired ? 'Expired' : relativeSeconds(v.sessionKeyExpiry, v.chainTime)
}

export default function VaultStatus({
  v,
  chain,
  ours,
  ownerIsOurKey,
  operatorIsOurKey,
  ownerKind,
  refreshing,
  children,
}: {
  v: VaultSnapshot
  chain: Chain
  /** The provenance ledger lists this vault as deployed by A-Identity (the launch-day vault, retired since 2026-11-11). */
  ours: boolean
  /** owner() is a key of ours. Anyone can deploy a contract naming one, so this alone says only that. */
  ownerIsOurKey: boolean
  /** operator() is a key of ours. */
  operatorIsOurKey?: boolean
  /** Whose wallet the owner key is, for a vault on the owner-held list. */
  ownerKind?: 'team' | 'external' | 'unstated'
  refreshing?: boolean
  /** What stands between the reading and the rules: approvals, the owner's controls, funding. */
  children?: ReactNode
}) {
  const amount = (x: bigint) => formatUnitsExact(x, v.decimals)
  const usd = (x: bigint) => `${amount(x)} USDC`
  const stamp = <ReadStamp v={v} refreshing={refreshing} compact />
  const h = vaultHeadline(v)
  const registryUsdc = usdcOf(chain)
  const resets = readableDate(v.resetsAt)
  // Ledger-backed and only for our own vault: anyone else's unknown code keeps the warning below.
  const earlierBuild = ours ? earlierBuildLine(v.network, v.address) : null
  // An address A-Identity retired as compromised (from the build, so it holds with the backend asleep):
  // as owner, the vault is someone else's to drain; as agent key, only its owner can cut it out.
  const ownerRetired = retiredKeyOf(v.owner)
  const operatorRetired = retiredKeyOf(v.operator)
  // A closed line must not hide a warning, so the contract's own lines open by themselves when they hold one.
  const contractWarns = (!v.knownBuild && !earlierBuild) || !v.usdcMatches

  return (
    <div className="space-y-5">
      <VaultReading
        frozen={v.frozen}
        text={h.text}
        state={
          <>
            <Chip tone={h.tone}>{h.state}</Chip>
            {ownerRetired && !ours && <Chip tone="danger">Retired owner: do not fund it</Chip>}
          </>
        }
        aside={
          v.autoApproveMax !== 0n && h.canPay && (
            <>
              A single agent payment above {usd(v.autoApproveMax)} is refused by the vault itself. The owner can still send more, by approving what the agent asks on this page, or by withdrawing to that address.
            </>
          )
        }
        figures={[
          { label: chain.testnet ? 'in the vault, test money' : 'in the vault, real money', value: amount(v.balance), unit: 'USDC' },
          { label: "left of today's limit", ...(v.remainingToday === null ? { value: 'No limit' } : { value: amount(v.remainingToday), unit: 'USDC' }) },
          { label: 'largest single payment', ...(v.autoApproveMax === 0n ? { value: 'No limit' } : { value: amount(v.autoApproveMax), unit: 'USDC' }) },
          keyFigure(keyEnds(v)),
        ]}
        share={v.dailyCap === 0n ? null : shareOf(v.spentToday, v.dailyCap)}
        spent={usd(v.spentToday)}
        spentLabel="Spent today (agent and owner payments, not withdrawals)"
        limit={v.dailyCap === 0n ? 'No daily limit' : usd(v.dailyCap)}
        limitLabel={v.dailyCap === 0n ? 'In this vault 0 means no limit' : 'Daily limit'}
        resets={
          <>
            The day resets at{' '}
            {resets ? (
              `${utcDateTime(v.resetsAt)} (${localDateTime(resets.toISOString())}, ${viewerTimeZone(resets)}).`
            ) : (
              <>
                a time we cannot read: the vault answered <Mono>{v.today.toString()}</Mono>, which is not a day.
              </>
            )}
          </>
        }
        foot={
          <dl className="grid gap-x-8 gap-y-4 xl:grid-cols-2">
            <div>
              <dt className="text-foreground/75">Owner</dt>
              <dd className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Mono>{v.owner}</Mono>
                <CopyButton text={v.owner} label="Copy" />
                <Explorer href={addressUrl(chain, v.owner)} />
                {ownerIsOurKey && <Chip tone="warn">One of our keys</Chip>}
                {ownerRetired && <Chip tone="danger">Retired address</Chip>}
              </dd>
            </div>
            <div>
              <dt className="text-foreground/75">Agent's key: it can only pay, within the limits</dt>
              <dd className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Mono>{v.operator}</Mono>
                {sameAddress(v.operator, ZERO_ADDRESS) && <Chip tone="warn">None set</Chip>}
                <CopyButton text={v.operator} label="Copy" />
                <Explorer href={addressUrl(chain, v.operator)} />
                {sameAddress(v.operator, v.owner) && <Chip tone="danger">Same key as the owner</Chip>}
                {operatorIsOurKey && <Chip tone="warn">One of our keys</Chip>}
                {operatorRetired && <Chip tone="danger">Retired address</Chip>}
              </dd>
            </div>
          </dl>
        }
        stamp={<ReadStamp v={v} refreshing={refreshing} />}
      />

      {/* One warning, once. The list of vaults tells the whole story of the launch-day vault. */}
      {ours && (
        <p className={ownerRetired ? NOTE.stop : NOTE.plain}>
          <span className="font-semibold">Launch-day vault. </span>
          {OURS_LABEL}
          {ownerRetired && " Its owner is an address that is not A-Identity's, and a vault can never change its owner, so do not put money in it."}
        </p>
      )}
      {!ours && ownerRetired && (
        <p className={NOTE.stop}>
          <span className="font-semibold">Retired owner. </span>
          {NAMES_RETIRED_KEY}
        </p>
      )}
      {!ours && ownerIsOurKey && (
        <p className={NOTE.careful}>
          <span className="font-semibold">Not a vault we list. </span>
          {NAMES_OUR_KEY}
        </p>
      )}
      {!v.knownBuild && !earlierBuild && (
        <p className={NOTE.careful}>
          <span className="font-semibold">Not one of our vaults. </span>
          It answers like one, but it is not built like ours, so the owner shown here may not be the one it obeys. This page offers no controls for it and no way to put money in.
        </p>
      )}
      {!v.usdcMatches && (
        <p role="alert" className={NOTE.stop}>
          <span className="font-semibold">Not real USDC. </span>
          The money this vault holds is not the USDC we know on this network.
        </p>
      )}
      {operatorRetired && !ownerRetired && (
        <p role="alert" className={NOTE.stop}>
          <span className="font-semibold">Retired agent key. </span>
          {operatorRetiredLine(operatorRetired, v)}
        </p>
      )}
      {!ours && !ownerIsOurKey && ownerKind === 'team' && (
        <p className={NOTE.plain}>
          <span className="font-semibold text-foreground">Team-owned. </span>
          Its owner key is an A-Identity team member's own wallet, listed that way on the public season report.
        </p>
      )}

      {children}

      <Group title="The rules of this vault" stamp={stamp}>
        <Rows>
          <Field label="Vault address">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="tracking-tight">
                <Mono>{v.address}</Mono>
              </span>
              <CopyButton text={v.address} label="Copy address" />
              <Explorer href={addressUrl(chain, v.address)} />
            </span>
          </Field>
          <Field label="Largest payment without you">
            {v.autoApproveMax === 0n ? (
              <>
                <Chip tone="warn">No limit</Chip> 0 means there is no limit for a single payment. The daily limit still applies.
              </>
            ) : (
              `${usd(v.autoApproveMax)} per payment. The vault refuses the agent anything above it. The owner can still send more, by approving what the agent asks on this page, or by withdrawing to that address.`
            )}
          </Field>
          <Field label="When the agent's key ends">
            {v.sessionKeyExpiry === 0n ? (
              <>
                <Chip tone="danger">No end date</Chip> The agent's key never ends. The owner should set an end date before this vault holds money.
              </>
            ) : v.sessionKeyExpiry === REVOKED_SESSION_EXPIRY ? (
              <>
                <Chip tone="warn">Revoked</Chip> The end date is in the past, so the current key cannot pay. A new end date turns on the key set now{v.frozen ? ', which can pay again once the vault is unfrozen' : ''}: the date belongs to the vault, not to one key.
              </>
            ) : readableDate(v.sessionKeyExpiry) === null ? (
              <>
                <Chip tone="danger">Unreadable end date</Chip> It reads <Mono>{v.sessionKeyExpiry.toString()}</Mono>, too far ahead to be a date, so the key has no real end.
              </>
            ) : (
              <>
                {v.expired ? 'Ended' : 'Ends'} {utcDateTime(v.sessionKeyExpiry)} ({relativeSeconds(v.sessionKeyExpiry, v.chainTime)}){' '}
                {v.expired ? <Chip tone="danger">Stopped</Chip> : <Chip tone="ok">Still works</Chip>}
              </>
            )}
          </Field>
          <Field label="Approved receivers">
            {v.allowlistEnabled ? (
              <>
                <Chip tone="accent">Only these</Chip> The agent can pay only receivers on the approved list. This page cannot show the list or add to it, so check a receiver below.
              </>
            ) : (
              <>
                <Chip tone="muted">No list</Chip> The agent may pay anyone. The two limits still apply.
              </>
            )}
            <AllowedChecker chain={chain} vault={v.address} enforced={v.allowlistEnabled} />
          </Field>
        </Rows>
      </Group>

      <div data-dev>
      <Folds>
        <Fold title="For developers" open={contractWarns}>
          <Rows>
            <Field label="Network">
              {networkName(chain)} <span className="text-foreground/70">({chain.caip2})</span>{' '}
              {chain.testnet ? <Chip tone="muted">Test USDC</Chip> : <Chip tone="warn">Real USDC</Chip>}
            </Field>
            <Field label="Balance, as the contract counts it">
              {v.balance.toString()} units at {v.decimals} decimals, from the vault's own balance().
            </Field>
            <Field label="Build">
              {v.knownBuild ? (
                <>
                  <Chip tone="ok">This page's build</Chip> AgentSpendPolicy from mcp/contracts, source sha256 {AGENT_SPEND_POLICY_SOURCE_SHA256.slice(0, 12)}...,
                  solc {AGENT_SPEND_POLICY_COMPILER.solc.split('+')[0]}. Its code matches byte for byte with the owner above and the token below in every
                  slot the contract reads them from, so the owner shown is the key it obeys.
                </>
              ) : earlierBuild ? (
                <>
                  <Chip tone="muted">Earlier build of ours</Chip> {earlierBuild}
                </>
              ) : (
                <>
                  <Chip tone="warn">Not this page's build</Chip> Its views answer like the vault, but its code is not the build this page deploys
                  with the owner above and the token below written into it, so the owner shown may not be the key it obeys. The page offers no controls
                  and no funding for it.
                </>
              )}
            </Field>
            <Field label="Token (usdc())">
              <span className="flex flex-wrap items-center gap-2">
                <Mono>{v.usdc}</Mono>
                {v.usdcMatches ? (
                  <Chip tone="ok">The registry's USDC</Chip>
                ) : (
                  <Chip tone="danger">Not the registry's USDC{registryUsdc ? ` (${registryUsdc.address})` : ''}</Chip>
                )}
              </span>
            </Field>
            <Field label="Code">
              <span className="flex flex-wrap items-center gap-2">
                <Mono>
                  {v.codeBytes.toLocaleString('en-US')} bytes, keccak256 {v.codeHash}
                </Mono>
                <CopyButton text={v.codeHash} label="Copy hash" />
              </span>
            </Field>
                      <Field label="Read at">
              Block {v.block.toString()} from {v.host}, network time {utcDateTime(v.chainTime)}.
            </Field>
          </Rows>
        </Fold>
      </Folds>
      </div>
    </div>
  )
}

/** Ask the vault whether one payee passes its allowlist, live: allowed(payee) at the latest block. */
function AllowedChecker({ chain, vault, enforced }: { chain: Chain; vault: string; enforced: boolean }) {
  const [payee, setPayee] = useState('')
  const [busy, setBusy] = useState(false)
  const [answer, setAnswer] = useState<string | null>(null)
  const id = `allowed-${vault.slice(2, 10)}`

  const check = async (e: FormEvent) => {
    e.preventDefault()
    const p = payee.trim()
    if (!isAddress(p, { strict: false })) {
      setAnswer('Enter a wallet address: 0x followed by 40 digits and letters from a to f.')
      return
    }
    setBusy(true)
    const r = await readAllowed(chain, vault, p)
    setBusy(false)
    if (!r) {
      setAnswer('The network did not answer. Try again in a moment.')
      return
    }
    setAnswer(
      `${r.allowed ? 'On the list' : 'Not on the list'}, read just now. ` +
        (enforced
          ? r.allowed
            ? 'The agent may pay it, within the limits.'
            : 'The agent cannot pay it while the list is on.'
          : 'The list is off, so this does not limit the agent today.'),
    )
  }

  return (
    <form onSubmit={check} className="mt-4 max-w-[560px]">
      <label htmlFor={id} className={LABEL}>
        Is a receiver on the list?
      </label>
      <div className="flex flex-wrap items-end gap-3 sm:flex-nowrap">
        <input
          id={id}
          type="text"
          spellCheck={false}
          autoComplete="off"
          value={payee}
          onChange={(e) => setPayee(e.target.value)}
          placeholder="0x..."
          className={INPUT_MONO}
        />
        <Button type="submit" variant="secondary" disabled={busy} className="min-h-[52px] shrink-0">
          {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          Check live
        </Button>
      </div>
      <p aria-live="polite" className={answer ? 'mt-3 text-small text-foreground/80' : 'sr-only'}>
        {answer}
      </p>
    </form>
  )
}
