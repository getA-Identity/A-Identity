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
import CopyBlock from '../../components/app/CopyBlock'

const CONTRACT_SOURCE = 'https://github.com/getA-Identity/A-Identity/tree/hackathon-submission/near/contracts/agent-spend-policy'

type Network = 'testnet' | 'mainnet'
const NETWORKS: { id: Network; label: string }[] = [
  { id: 'testnet', label: 'Testnet' },
  { id: 'mainnet', label: 'Mainnet' },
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

const stepsFor = (network: Network): { title: string; subtitle: string; text: string }[] => [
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
  {
    title: 'If the withdrawal returns false',
    subtitle: 'Nothing moved. Check that your account is registered on the token.',
    text: view(network, 'TOKEN_ID', 'storage_balance_of', '{"account_id":"OWNER_ID"}'),
  },
  {
    title: 'If that answers null',
    subtitle: 'Register your account on the token, then withdraw again.',
    text: call(network, 'TOKEN_ID', 'storage_deposit', '{"account_id":"OWNER_ID","registration_only":true}', '10 Tgas', '0.00125 NEAR'),
  },
]

export default function NearVault() {
  const [network, setNetwork] = useState<Network>('testnet')

  return (
    <AppPage
      title="NEAR vault"
      description="This site no longer runs a console for NEAR vaults. A vault on NEAR is its own contract: it keeps working on chain, and its owner still controls it. These are the commands to read it, freeze it and take the tokens out."
    >
      <div className="space-y-4">
        <section className="rounded-2xl border border-border bg-card p-5 text-sm leading-relaxed text-foreground/75">
          <h2 className="font-semibold text-foreground">Before you start</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li>
              Install the public NEAR command line, near-cli-rs (the command is <code className="font-mono text-xs">near</code>), and
              sign in with the account that owns the vault: <code className="font-mono text-xs">near account import-account</code>.
            </li>
            <li>You need that account's full-access key. A withdrawal attaches 1 yoctoNEAR, and a limited key cannot do that.</li>
            <li>Replace VAULT_ID, OWNER_ID and TOKEN_ID with your own. Step 1 shows the owner and the token.</li>
            <li>Never paste a key or a seed phrase into a web page.</li>
          </ul>
        </section>

        <div className="flex gap-1.5" role="group" aria-label="Network">
          {NETWORKS.map((n) => (
            <button
              key={n.id}
              type="button"
              aria-pressed={network === n.id}
              onClick={() => setNetwork(n.id)}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors duration-[120ms] ${
                network === n.id
                  ? 'border-foreground/60 text-foreground'
                  : 'border-border text-foreground/60 hover:text-foreground'
              }`}
            >
              {n.label}
            </button>
          ))}
        </div>

        {stepsFor(network).map((s) => (
          // Keyed by network too, so "Copied" never carries over to the other network's command.
          <CopyBlock key={`${network}-${s.title}`} {...s} />
        ))}

        <section className="rounded-2xl border border-border bg-card p-5 text-sm leading-relaxed text-foreground/75">
          <h2 className="font-semibold text-foreground">Good to know</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li>The NEAR inside the vault account pays for its storage and gas. The contract has no method that returns it.</li>
            <li>
              Circle's USDC on NEAR {network} is <code className="break-all font-mono text-xs">{USDC[network]}</code>.
            </li>
            <li>
              The methods above are in{' '}
              <a href={CONTRACT_SOURCE} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent hover:underline">
                the contract source
              </a>
              .
            </li>
          </ul>
        </section>
      </div>
    </AppPage>
  )
}
