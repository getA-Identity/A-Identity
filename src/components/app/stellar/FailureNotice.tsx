/**
 * One place that turns a stopped owner action into what happened and what to do next.
 *
 * Every code gets a specific sentence and a next step, never a bare "something went wrong":
 * the person reading this is the vault's owner, and the next step is usually something only
 * they can do (switch the wallet's network, fund the account, add a trustline).
 *
 * A contract refusal is named in plain words from the contract's own error table
 * (soroban/contracts/agent-spend-policy/src/error.rs). The numbers are frozen ABI there, so
 * the table below is keyed by name and the number is shown beside it for anyone checking.
 */
import type { ReactNode } from 'react'
import type { VaultFailure } from '../../../lib/stellar/vault'
import { vaultBuildFor } from '../../../lib/stellar/vault-direct'
import { FREIGHTER_URL, stellarChainFor, txExplorerUrl } from '../../../lib/stellar/vault-read'
import { Notice } from '../../site/Notice'
import { CopyButton, Mono, Out } from './bits'
import { LINK, netPlace } from './look'

/** Testnet XLM for fees. The person clicks it; this page never calls it. */
const FRIENDBOT = 'https://friendbot.stellar.org/?addr='

/** The contract's typed errors, one sentence each. */
const CONTRACT_ERROR_TEXT: Record<string, string> = {
  Frozen: 'The vault is frozen, so the agent cannot spend. The owner can still unfreeze it, withdraw, or pay directly.',
  SessionKeyExpired: "The agent's key has ended, so the vault refuses its payments until the owner extends it.",
  PayeeNotAllowed: 'The approved list is on and this receiver is not on it.',
  AboveAutoApprove: 'This payment is above the largest one the vault allows without the owner.',
  DailyCapExceeded: "This payment would take today's spending over the daily limit.",
  InvalidAmount: 'The amount is zero or negative. The vault only moves amounts above zero.',
  InvalidPayee: 'The address is the vault itself or the address of the money, so nothing would move.',
  MathOverflow: 'The amount is too large for the vault to count, so it refused.',
  InsufficientBalance: 'The vault does not hold enough to cover this amount.',
  OwnerIsOperator: 'The owner and the agent would have the same key, which the vault never allows.',
}

/** What to do after each contract refusal, for the owner reading it. */
const CONTRACT_ERROR_NEXT: Record<string, string> = {
  Frozen: 'Unfreeze the vault first if you meant to let the agent pay again.',
  SessionKeyExpired: "Extend the agent's key, or make the payment as the owner.",
  PayeeNotAllowed: 'Add the receiver to the approved list, or turn the list off.',
  AboveAutoApprove: 'Raise the limit for one payment, or make the payment as the owner.',
  DailyCapExceeded: 'Wait for the new day at 00:00 UTC, or raise the daily limit.',
  InvalidAmount: 'Enter an amount above zero.',
  InvalidPayee: 'Send it to an account, not to the vault or the address of the money.',
  MathOverflow: 'Use a smaller amount.',
  InsufficientBalance: 'Use a smaller amount (Max fills in what is there), or put money in the vault first.',
  OwnerIsOperator: 'Pick a key for the agent that is not the owner account.',
}

type Props = {
  failure: VaultFailure
  /** The owner account, for the Friendbot link and the not-owner sentence. */
  owner?: string
  /** CAIP-2 of the vault, for the explorer link and the network sentence. */
  network?: string
  /** The wallet install link the kit reported, when it did. */
  installUrl?: string
  /** Rendered as the next step for no_session and not_your_wallet (the sign-in button). */
  signIn?: ReactNode
}

export default function FailureNotice({ failure, owner, network, installUrl, signIn }: Props) {
  const { title, body, next } = explain(failure, { owner, network, installUrl, signIn })
  // Signing in is a step still to take, not something that went wrong, so it is not red.
  const waits: VaultFailure['code'][] = ['pending', 'restore_needed', 'not_accepted', 'no_session']
  const tone = waits.includes(failure.code) ? 'warn' : 'danger'
  return (
    <Notice tone={tone === 'warn' ? 'careful' : 'stop'} role="alert" title={title}>
      {body && <div className="break-words">{body}</div>}
      <div className={body ? 'mt-2' : undefined}>
        <span className="font-semibold text-foreground">Next step: </span>
        {next}
      </div>
    </Notice>
  )
}

function explain(
  f: VaultFailure,
  ctx: { owner?: string; network?: string; installUrl?: string; signIn?: ReactNode },
): { title: string; body?: ReactNode; next: ReactNode } {
  const target = f.targetNetwork ?? ctx.network
  const net = netPlace(target)
  const testnet = stellarChainFor(target)?.testnet === true
  switch (f.code) {
    case 'no_wallet':
      return {
        title: 'No Stellar wallet extension is installed in this browser.',
        body: 'You can read everything above without one. To act as the owner you need the owner key, in a wallet that says which network it is on. A web wallet does not.',
        next: (
          <>
            Install{' '}
            <a href={ctx.installUrl ?? FREIGHTER_URL} target="_blank" rel="noopener noreferrer" className={LINK}>
              Freighter
            </a>
            , unlock it, then reload this page.
          </>
        ),
      }
    case 'no_signer':
      return { title: 'No wallet is connected in this tab.', next: 'Press Connect wallet above and pick the owner account.' }
    case 'wallet_network_unknown':
      return {
        title: 'This wallet does not say which network it is on.',
        body: f.message,
        next: 'Use Freighter, or another wallet that says its network, then connect again.',
      }
    case 'wrong_network':
      return {
        title: `Your wallet is not on ${net}.`,
        body: f.message,
        next: (
          <>
            In Freighter, open Settings, then Network, and choose <span data-names>{testnet ? 'Testnet' : 'Mainnet'}</span>. Then press the button again.
          </>
        ),
      }
    case 'not_owner':
      return {
        title: 'The connected account is not the owner of this vault.',
        body: f.message,
        next: 'Pick the owner account inside the wallet and connect again. Only the owner can sign these steps.',
      }
    case 'not_your_wallet':
      return {
        title: 'You have not proved here that this wallet is yours.',
        body: f.message,
        next: ctx.signIn ?? 'Sign in with this wallet, or link it from your Profile page, then press the button again.',
      }
    case 'no_session':
      return {
        title: 'Sign in with this wallet to act as the owner.',
        body: 'We prepare each step for you to sign, and we do that only for someone who is signed in. Signing in is one signed message: no payment, no fee.',
        next: ctx.signIn ?? 'Sign in with the owner wallet, then press the button again.',
      }
    case 'rejected':
      return {
        title: 'You rejected the request in the wallet.',
        body: 'Nothing was signed and nothing was sent.',
        next: 'Press the button again when you are ready.',
      }
    case 'insufficient_xlm':
      return {
        title: 'The owner account does not have enough XLM for the network fee.',
        body:
          f.availableXlm || f.neededXlm ? (
            <>
              It has {f.availableXlm ?? 'an unknown amount of'} XLM and needs about {f.neededXlm ?? 'an unknown amount of'} XLM. The owner
              account pays the fee.
            </>
          ) : (
            f.message
          ),
        next:
          testnet && ctx.owner ? (
            <>
              Get free test XLM from{' '}
              <a href={`${FRIENDBOT}${ctx.owner}`} target="_blank" rel="noopener noreferrer" className={LINK}>
                Friendbot
              </a>
              {' '}if the account is new (Friendbot only opens accounts). Otherwise send it test XLM from another test account. Then press
              the button again.
            </>
          ) : (
            'Send XLM to the owner account, then press the button again.'
          ),
      }
    case 'no_trustline':
      return {
        title: 'The receiver cannot take this money yet.',
        body: (
          <>
            {f.destination ? <Mono>{f.destination}</Mono> : 'The receiver'} has not added{' '}
            {f.asset ? <Mono>{f.asset}</Mono> : 'USDC'} to its account, so the payment would fail. Nothing was signed.
          </>
        ),
        next: (
          <>
            The receiver has to add it first. In Freighter: Manage assets, Add an asset, pick USDC with the issuer shown above, and approve
            the change. Or send to an account that already holds USDC.
            {f.asset && (
              <span className="ml-1 inline-block align-middle">
                <CopyButton text={f.asset} label="Copy asset" />
              </span>
            )}
          </>
        ),
      }
    case 'refused': {
      const name = f.errorName ?? ''
      const plain = CONTRACT_ERROR_TEXT[name]
      return {
        title: 'The vault refused it.',
        body: (
          <>
            {plain ?? f.message}
            {name && (
              <span data-dev className="mt-1 block text-small">
                For developers: {name}
                {typeof f.errorCode === 'number' ? `, error ${f.errorCode}` : ''}
              </span>
            )}
            <Landed f={f} network={ctx.network} />
          </>
        ),
        next: CONTRACT_ERROR_NEXT[name] ?? 'Read the vault again. The values above show what it will accept.',
      }
    }
    case 'restore_needed':
      return {
        title: 'Part of this vault is asleep.',
        body: (
          <>
            Stellar puts a vault aside when nobody used it for a long time. Nothing in it is lost, but this step cannot be prepared until the
            vault is woken. {f.message}
          </>
        ),
        next: (
          <>
            Somebody has to wake it first, and this page does not do that. Anyone can, from any account that holds XLM. A developer does it with{' '}
            <code className="font-mono text-small">stellar contract restore</code>. Then press the button again.
          </>
        ),
      }
    case 'pending': {
      const href = f.hash && ctx.network ? txExplorerUrl(ctx.network, f.hash) : null
      return {
        title: 'Sent, not confirmed yet.',
        body: f.hash ? <Mono>{f.hash}</Mono> : 'It is waiting for the network.',
        next: (
          <>
            Do not sign it again. It may still go through for a while, and this page keeps checking.
            {href && (
              <Out href={href} className="ml-1">See the public record</Out>
            )}
          </>
        ),
      }
    }
    case 'not_accepted':
      return {
        title: 'The network did not take it right now.',
        body: 'Nothing was sent on, and nothing moved.',
        next: 'You can press the button again in a few seconds.',
      }
    case 'failed':
      return {
        title: f.landed ? 'It reached the network and failed.' : 'The network refused it.',
        body: (
          <>
            {f.resultCode ? (
              <>
                {f.message} The network's own code for it is <Mono>{f.resultCode}</Mono>.
              </>
            ) : (
              f.message
            )}
            <Landed f={f} network={ctx.network} />
          </>
        ),
        next: 'Read the vault again, then retry. If the same code comes back, it names what to fix.',
      }
    case 'bad_request':
      return { title: 'The request was not valid.', body: f.message, next: 'Check the amount and the address, then try again.' }
    case 'unknown_vault':
      return {
        title: 'We do not prepare steps for this vault.',
        body: f.message,
        next: 'We do it for the vaults we list, and for vaults made with our own code that belong to a wallet you signed in with or linked.',
      }
    case 'unreachable':
      return { title: 'Our server did not answer.', body: f.message, next: 'Wait a few seconds, it may be waking up. Then read the vault again and retry.' }
    case 'mainnet_ack_needed':
      return {
        title: 'Tick the real-money box first.',
        body: f.message,
        next: 'Read the four points in the real-money box on this page, tick it, then press the button again.',
      }
    case 'over_limit': {
      const limits = vaultBuildFor(target)?.newVaultLimits
      return {
        title: 'That is above what this page sets with real money.',
        body: f.message,
        next: limits
          ? `Enter a daily limit of at most ${limits.dailyCap} USDC and a single payment of at most ${limits.perPayment} USDC, then try again.`
          : 'Enter smaller limits, then try again.',
      }
    }
    case 'deploy_closed':
      return {
        title: 'New vaults are not open on this network yet.',
        body: f.message,
        next: 'Create a vault with test money for now. The vaults that exist keep working.',
      }
    case 'rpc_unreachable':
      return {
        title: 'The Stellar network did not answer.',
        body: f.message,
        next: 'Check your connection and press the button again. If something was already sent, read the vault first, so nothing is signed twice.',
      }
    case 'wallet_error':
    default:
      return { title: 'The wallet stopped the request.', body: f.message, next: 'Open the wallet, finish or dismiss any prompt there, then press the button again.' }
  }
}

/**
 * The transaction behind a refusal or failure, when there is one: its hash, a link to check
 * it on the explorer, and, when it made a ledger, that the fee was charged. A landed failure
 * spent the owner's fee, so it is never shown as if nothing happened.
 */
function Landed({ f, network }: { f: VaultFailure; network?: string }) {
  if (!f.hash) return null
  const href = (network ? txExplorerUrl(network, f.hash) : null) ?? f.explorerUrl ?? null
  return (
    <span className="mt-2 block">
      {f.landed && <span className="block">It reached the network and the network fee was charged to your account. Nothing in the vault moved.</span>}
      <span className="mt-1 flex flex-wrap items-center gap-2">
        <Mono>{f.hash}</Mono>
        {href && (
          <Out href={href}>See the public record</Out>
        )}
      </span>
    </span>
  )
}
