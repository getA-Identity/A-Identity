/**
 * /app/vault/near: how the owner of a spend vault on NEAR reads it, freezes it and takes the
 * tokens out, with the public NEAR command line.
 *
 * Static text. The page reads no chain, opens no wallet and ignores the query string, so an old
 * link with ?vault= still lands on the same instructions. The commands follow the vault contract's
 * own methods: freeze takes the owner and no deposit, withdraw takes the owner and exactly
 * 1 yoctoNEAR, works while the vault is frozen, and has no destination other than the owner.
 */
import { useState } from 'react'
import AppPage from '../../components/app/AppPage'
import { CodeBlock } from '../../components/site/CodeBlock'
import { Fold, Folds } from '../../components/site/Fold'
import { BLOCK_TITLE, LINK } from '../../components/app/stellar/look'
import { Panel } from '../../components/ui/panel'
import { cn } from '../../lib/utils'

const CONTRACT_SOURCE = 'https://github.com/getA-Identity/A-Identity/tree/hackathon-submission/near/contracts/agent-spend-policy'

type Network = 'testnet' | 'mainnet'
const NETWORKS: { id: Network; label: string }[] = [
  { id: 'testnet', label: 'Test money' },
  { id: 'mainnet', label: 'Real money' },
]

/** Circle's USDC token account on each network. */
const USDC: Record<Network, string> = {
  testnet: '3e2210e1184b45b64c8a434c0a7e7b23cc04ea7eb7a6c3c32520d03d4afcb8af',
  mainnet: '17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1',
}

const view = (network: Network, account: string, method: string, args: string) =>
  `near contract call-function as-read-only ${account} ${method} json-args '${args}' network-config ${network} now`

const call = (network: Network, account: string, method: string, args: string, gas: string, deposit: string) =>
  `near contract call-function as-transaction ${account} ${method} json-args '${args}' prepaid-gas '${gas}' attached-deposit '${deposit}' sign-as OWNER_ID network-config ${network} sign-with-keychain send`

type Command = { title: string; subtitle: string; text: string }

const stepsFor = (network: Network): Command[] => [
  {
    title: '1. Read the vault',
    subtitle: 'Signs nothing. The answer names owner_id, token_id and frozen.',
    text: view(network, 'VAULT_ID', 'get_config', '{}'),
  },
  {
    title: '2. Freeze it',
    subtitle: 'Every agent payment is refused from then on. You can still withdraw while it is frozen.',
    text: call(network, 'VAULT_ID', 'freeze', '{}', '30 Tgas', '0 NEAR'),
  },
  {
    title: '3. See how much it holds',
    subtitle: "The number is in the token's smallest unit. For USDC, 1000000 is 1 USDC.",
    text: view(network, 'TOKEN_ID', 'ft_balance_of', '{"account_id":"VAULT_ID"}'),
  },
  {
    title: '4. Withdraw',
    subtitle: 'Put the number from step 3 in place of AMOUNT and keep the quotes. The tokens can only go to the owner account. It returns true when they moved.',
    text: call(network, 'VAULT_ID', 'withdraw', '{"amount":"AMOUNT"}', '50 Tgas', '1 yoctoNEAR'),
  },
]

/** Only for an owner whose withdrawal came back as false, so these stay folded. */
const refusedFor = (network: Network): Command[] => [
  {
    title: 'Is your account registered on the token?',
    subtitle: 'Nothing moved, so your tokens are still in the vault. Ask the token first.',
    text: view(network, 'TOKEN_ID', 'storage_balance_of', '{"account_id":"OWNER_ID"}'),
  },
  {
    title: 'If that answers null',
    subtitle: 'Register your account on the token once, then withdraw again.',
    text: call(network, 'TOKEN_ID', 'storage_deposit', '{"account_id":"OWNER_ID","registration_only":true}', '10 Tgas', '0.00125 NEAR'),
  },
]

/** These commands are one long line each: broken over lines, the whole of one can be read before it is run. */
const WHOLE = '[&_pre]:whitespace-pre-wrap [&_pre]:[overflow-wrap:anywhere]'
const CODE = 'rounded-md bg-foreground/[0.07] px-1.5 py-0.5 font-mono text-small'

export default function NearVault() {
  const [network, setNetwork] = useState<Network>('testnet')

  return (
    <AppPage
      tone="violet"
      title="NEAR vault"
      description="We no longer run a screen for vaults on NEAR. A vault there keeps working on its own, and its owner still controls it. If you own one, this page shows how to read it, freeze it and take your money out."
    >
      <div className="grid gap-[var(--gap)] gap-y-10 xl:grid-cols-12">
      <Panel tone="lilac" className="self-start xl:sticky xl:top-24 xl:col-span-4">
        <h2 className={BLOCK_TITLE}>Before you start</h2>
        <ul className="mt-4 list-disc space-y-2.5 pl-5 text-body text-foreground/80 marker:text-foreground/50">
          <li>
            Install the public NEAR command line, near-cli-rs (the command is <code className={CODE}>near</code>), and sign in with the
            account that owns the vault: <code className={CODE}>near account import-account</code>.
          </li>
          <li>You need that account's full-access key. A withdrawal attaches 1 yoctoNEAR, and a limited key cannot do that.</li>
          <li>Replace VAULT_ID, OWNER_ID and TOKEN_ID with your own. Step 1 shows the owner and the token.</li>
          <li>Never paste a key or your recovery words into a web page.</li>
        </ul>
      </Panel>

      <section className="min-w-0 xl:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
          <h2 className={BLOCK_TITLE}>The commands, in order</h2>
          <div className="flex rounded-full bg-foreground/[0.07] p-1" role="group" aria-label="Network">
            {NETWORKS.map((n) => (
              <button
                key={n.id}
                type="button"
                aria-pressed={network === n.id}
                onClick={() => setNetwork(n.id)}
                className={cn(
                  'min-h-11 rounded-full px-5 text-small font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
                  network === n.id ? 'bg-foreground text-background' : 'text-foreground/75 hover:text-foreground',
                )}
              >
                {n.label}
              </button>
            ))}
          </div>
        </div>
        <p aria-live="polite" className="mt-3 text-small text-foreground/75">
          {network === 'mainnet' ? 'Written for the real NEAR network: real money.' : 'Written for the NEAR test network: not real money.'}
        </p>
        <div className="mt-5 space-y-4">
          {stepsFor(network).map((s) => (
            // Keyed by network too, so "Copied" never carries over to the other network's command.
            <CodeBlock key={`${network}-${s.title}`} title={s.title} note={s.subtitle} code={s.text} className={WHOLE} />
          ))}
        </div>
      
      <Folds className="mt-8">
        <Fold size="sm" title="If the withdrawal returns false">
          <div className="space-y-4 pt-1">
            {refusedFor(network).map((s) => (
              <CodeBlock key={`${network}-${s.title}`} title={s.title} note={s.subtitle} code={s.text} className={WHOLE} />
            ))}
          </div>
        </Fold>
        <Fold size="sm" title="For developers" aside="Storage and source">
          <ul data-dev className="list-disc space-y-2 pl-5">
            <li>The NEAR inside the vault account pays for its storage and gas. The contract has no method that returns it.</li>
            <li>
              Circle's USDC on NEAR {network} is <code className={cn(CODE, 'break-all')}>{USDC[network]}</code>.
            </li>
            <li>
              The methods above are in{' '}
              <a href={CONTRACT_SOURCE} target="_blank" rel="noopener noreferrer" className={LINK}>
                the contract source
              </a>
              .
            </li>
          </ul>
        </Fold>
      </Folds>
        </section>
      </div>
    </AppPage>
  )
}
