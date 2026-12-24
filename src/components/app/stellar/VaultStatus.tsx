/**
 * One Stellar vault's live state, owner's question first.
 *
 * The ink block answers "can my agent pay, and how much more today?" in one sentence, from the
 * same read as everything around it, with the balance, the day's limit, the owner and the ledger
 * and time of the read. Under it stand whatever the page puts there (`children`: the owner's
 * controls), the rules in words, and the part for developers.
 *
 * Amounts are compared in base units (BigInt over the raw strings), never as floats, so a
 * headline cannot round a balance that is a stroop short into "can spend".
 */
import type { ReactNode } from 'react'
import {
  addressExplorerUrl,
  isZero,
  localDateTime,
  money,
  relativeTo,
  stellarChainFor,
  viewerTimeZone,
  vaultHeadline,
  type VaultRead,
} from '../../../lib/stellar/vault-read'
import { Fold, Folds } from '../../site/Fold'
import { Notice } from '../../site/Notice'
import AllowlistChecker from './AllowlistChecker'
import ReadStamp from './ReadStamp'
import VaultReading from './VaultReading'
import { keyFigure, moneyWord, shareOf } from './look'
import { Chip, CopyButton, Field, Group, Mono, Out, Rows } from './bits'

/** The share of the day's limit that is spent, or null with no limit. Amounts nothing can parse read as no share. */
function spentShare(v: VaultRead): number | null {
  if (isZero(v.dailyCap)) return null
  try {
    return shareOf(BigInt(v.spentToday.raw), BigInt(v.dailyCap.raw))
  } catch {
    return 0
  }
}

export default function VaultStatus({ v, refreshing, children }: { v: VaultRead; refreshing?: boolean; /** What stands between the reading and the rules: the owner's controls. */ children?: ReactNode }) {
  const sym = v.tokenSymbol || 'USDC'
  const stamp = <ReadStamp ledger={v.ledger} readAt={v.readAt} refreshing={refreshing} />
  const h = vaultHeadline(v)
  const resets = new Date(v.resetsAt)
  const tokenHref = addressExplorerUrl(v.network, v.token)
  const ownerHref = addressExplorerUrl(v.network, v.owner)
  const operatorHref = addressExplorerUrl(v.network, v.operator)
  // Both have to say testnet before anything here is called test money.
  const real = v.realMoney || stellarChainFor(v.network)?.testnet !== true

  return (
    <div className="space-y-6">
      <VaultReading
        frozen={v.frozen}
        text={h.text}
        state={
          <>
            {v.frozen ? <Chip tone="danger">Frozen</Chip> : <Chip tone="ok">Active</Chip>}
          </>
        }
        aside={
          !isZero(v.autoApproveMax) &&
          !v.frozen && <>A single payment above {money(v.autoApproveMax, sym)} is refused by the vault, unless the owner makes it.</>
        }
        figures={[
          { label: real ? 'in the vault, real money' : 'in the vault, test money', value: v.balance.display, unit: sym },
          { label: "left of today's limit", ...(v.remainingToday ? { value: v.remainingToday.display, unit: sym } : { value: 'No limit' }) },
          { label: 'largest single payment', ...(isZero(v.autoApproveMax) ? { value: 'No limit' } : { value: v.autoApproveMax.display, unit: sym }) },
          keyFigure(v.sessionKeyExpiry === 0 ? 'Never' : v.sessionKeyExpired ? 'Expired' : relativeTo(v.sessionKeyExpiry)),
        ]}
        share={spentShare(v)}
        spent={money(v.spentToday, sym)}
        spentLabel="Spent today (agent and owner payments, not withdrawals)"
        limit={isZero(v.dailyCap) ? 'No daily cap' : money(v.dailyCap, sym)}
        limitLabel={isZero(v.dailyCap) ? 'In this vault 0 means no limit' : 'Daily limit'}
        resets={
          <>
            The day resets at{' '}
            {Number.isNaN(resets.getTime()) ? (
              v.resetsAt
            ) : (
              <>
                {localDateTime(v.resetsAt)} ({viewerTimeZone(resets)}), which is 00:00 UTC.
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
                {ownerHref && <Out href={ownerHref}>Public record</Out>}
                {v.ownerKind === 'smart-account' && <Chip tone="accent">Signs with a passkey</Chip>}
              </dd>
            </div>
            <div>
              <dt className="text-foreground/75">The agent's key</dt>
              <dd className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Mono>{v.operator}</Mono>
                <CopyButton text={v.operator} label="Copy" />
                {operatorHref && <Out href={operatorHref}>Public record</Out>}
              </dd>
            </div>
          </dl>
        }
        stamp={stamp}
      />

      {children}

      <Group title="The rules of this vault" stamp={stamp}>
        <Rows>
          <Field label="Largest payment without the owner">
            {isZero(v.autoApproveMax)
              ? 'No limit: 0 means the vault does not limit a single payment. The daily limit still applies.'
              : `${money(v.autoApproveMax, sym)} per payment. Anything above it is refused unless the owner pays it.`}
          </Field>
          <Field label="When the agent's key ends">
            {v.sessionKeyExpiry === 0 ? (
              "Never: the agent's key has no time limit."
            ) : (
              <>
                It ends {localDateTime(v.sessionKeyExpiry)} ({relativeTo(v.sessionKeyExpiry)}){' '}
                {v.sessionKeyExpired ? <Chip tone="danger">Expired</Chip> : <Chip tone="ok">Active</Chip>}
              </>
            )}
          </Field>
          <Field label="Approved receivers">
            {v.allowlistEnabled ? (
              <>
                <Chip tone="accent">On</Chip> Only receivers on the approved list can be paid.
              </>
            ) : (
              <>
                <Chip tone="muted">Off</Chip> Any receiver can be paid. The daily limit and the limit for one payment still apply.
              </>
            )}
            <AllowlistChecker network={v.network} contract={v.contract} />
          </Field>
        </Rows>
      </Group>

      {/* Two things an owner has to know even with the line below closed. */}
      {!v.knownBuild && (
        <Notice tone="careful" title="This vault was not made with our own code">
          It answers like one of our vaults, but we did not publish what it runs. Do not put money in it on our word.
        </Notice>
      )}
      {v.ttl.archived && (
        <Notice tone="careful" title="Part of this vault is asleep">
          Stellar puts a vault aside when nobody used it for a long time. Nothing in it is lost. The next payment or change wakes it, and that one costs a higher network fee.
        </Notice>
      )}

      <Folds>
        <Fold title="For developers" open={!v.knownBuild || v.ttl.archived}>
          <div data-dev>
          <Rows>
            <Field label="Vault contract">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Mono>{v.contract}</Mono>
                <CopyButton text={v.contract} label="Copy id" />
                <Out href={v.explorer.contract}>Explorer</Out>
              </span>
            </Field>
            <Field label="Network">
              Stellar, {moneyWord(v.network)} <span className="text-foreground/75">({v.network})</span>
            </Field>
            <Field label="Read at">Ledger {v.ledger.toLocaleString('en-US')}</Field>
            {v.roleLabel && <Field label="Its place in our registry">{v.roleLabel}</Field>}
            <Field label="Token contract">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Mono>{v.token}</Mono>
                {tokenHref && <Out href={tokenHref}>Explorer</Out>}
              </span>
            </Field>
            <Field label="Instance entry">
              {v.ttl.archived ? (
                <Chip tone="warn">Archived: the next call restores it</Chip>
              ) : v.ttl.liveUntilLedger ? (
                <>Live until ledger {v.ttl.liveUntilLedger.toLocaleString('en-US')}</>
              ) : (
                'Not reported'
              )}
            </Field>
            <Field label="Build">
              {v.knownBuild ? (
                <>AgentSpendPolicy {v.build ?? '(version not recorded)'}</>
              ) : (
                <>Not a build we published: its views answer like the vault, but the code hash is not in our list.</>
              )}
            </Field>
            <Field label="Code hash">
              <span className="flex flex-wrap items-center gap-2">
                <Mono>{v.wasmHash}</Mono>
                <CopyButton text={v.wasmHash} label="Copy" />
              </span>
            </Field>
          </Rows>
          {v.note && <p className="mt-5 text-small text-foreground/75">{v.note}</p>}
          </div>
        </Fold>
      </Folds>
    </div>
  )
}
