import { CHAIN_BY_ID, type ChainId } from '../../lib/chains'
import { short } from '../../lib/format'
import ChainLogo from '../app/ChainLogo'
import { Fact, OutLink } from '../proof/parts'
import { Fold } from '../site/Fold'
import { Tag } from '../site/Tag'

/**
 * The ERC-8004 identities we hold on the chains in our registry: one line per agent, and its
 * story, owner, first transaction and reputation anchor when the line is opened.
 *
 * Only agents A-Identity holds today. Two agents A-Identity registered (Base
 * #73232 and Arbitrum One #1259) are still held by the former operating wallet,
 * an address A-Identity retired on 2026-11-11 because someone else holds its key,
 * so they are not ours any more and have no line here; the proof pages list them
 * as former agents. Arc testnet #849980 and Robinhood Chain testnet #0 were held
 * by it too until 2026-11-17, when they moved to the founder's wallet, so they
 * are ours again and are back in the list.
 *
 * The agent list is a hand-typed mirror of public/.well-known/agent-card.json
 * `registrations` plus mcp/src/chains/provenance.ts, with owners as ownerOf read live
 * between 2026-11-10 and 2026-11-17, after the moves of those days took five agents to a
 * wallet a person holds; nothing here is invented. chains/retired.test.ts holds the list to
 * both of them.
 */

type OnchainAgent = {
  chain: ChainId
  tokenId: string
  owner: string
  tx: string
  note: string
  mission: string
  /**
   * The reputation anchor our oracle validator wrote for this agent. With `revoked` the validator took
   * it back (revokeFeedback), so the line shows the revocation and links it, never the score.
   */
  anchor?: { score: number; tx: string; revoked?: { on: string; tx: string } }
}

// The founder's own wallet, which a person holds: the rescue of 2026-11-10/11 moved Robinhood Chain #0, Celo #9759
// and Arc Mainnet #0 here from addresses A-Identity has since retired, because someone else holds their keys, and
// Arc testnet #849980 and Robinhood Chain testnet #0 followed from the former operating wallet on 2026-11-17.
const OWNER_FOUNDER = '0xCB8824ffAF30687E36374C08eC52298b62871bdf'

const OUR_AGENTS: OnchainAgent[] = [
  {
    chain: 'arc-mainnet',
    tokenId: '0',
    owner: OWNER_FOUNDER,
    tx: '0x1d9f57113cee71e6a0aa73d0905d02f88a08877489c05828e604db2a48412844',
    note: "The registry's first mint, on the day Arc Mainnet opened.",
    mission:
      'The identity behind the Arc Mainnet rails, where paid trust checks have settled in USDC through Circle Gateway nanopayments and our own EIP-3009 facilitator since the day Arc Mainnet opened, 2026-09-16. Token #0 is the first mint this registry recorded. It moved to the founder\'s wallet on 2026-11-11.',
    anchor: { score: 60, tx: '0xbc70c4ce2ded14e17809d6cdcb2d365f85b4fe22e77957890bf1dac3bf1ecee9' },
  },
  {
    chain: 'arc',
    tokenId: '849980',
    owner: OWNER_FOUNDER,
    tx: '0x506b125f3a0481667e3a00dcb86f48cbcaa35c643af963365e9389b06a8f8e54',
    note: 'Meridian, with the founder since 2026-11-17.',
    mission:
      'Meridian, the phase-1 showcase research agent, registered on 2026-07-10. It moved to the founder\'s wallet on 2026-11-17 from an address A-Identity retired, and the move cleared its agent wallet, so its 2026-07-10 KYA attestation is about a wallet it no longer declares. The same day our oracle revoked the first reputation anchor it ever wrote, 542/1000 from 2026-07-22, so no anchor of ours stands for it now.',
    anchor: {
      score: 542,
      tx: '0x3f5429819347fb0f75e66ee1416fc2c9ad3dade8fb1bf8dac1b9d2606de92a8c',
      revoked: { on: '2026-11-17', tx: '0x258a45213695e716fdce2caff60bf32181f2207ef140477e6b3b809be011d6c0' },
    },
  },
  {
    chain: 'rhchain',
    tokenId: '0',
    owner: OWNER_FOUNDER,
    tx: '0x602ce85ad044836b39918311a3031dcd689e4be0d23aed9ed0ac9227d46ec79e',
    note: "The registry's first mint, and it is ours.",
    mission:
      'The identity behind the Robinhood Chain x402 rail, settling USDG through our own facilitator. Token #0 is the first mint this mainnet registry ever recorded.',
    anchor: { score: 60, tx: '0xe11d5d0f46a9b08b8fe6c623ad0f35e898a3c2db67937377083253fe6b260979' },
  },
  {
    chain: 'celo',
    tokenId: '9759',
    owner: OWNER_FOUNDER,
    tx: '0x0a821026621e5b35ff5602f81348b276b0d0f1b61a3892365658295fc5bcb22e',
    note: 'The identity behind the Celo x402 rail.',
    mission:
      'The identity behind the Celo x402 rail, where payments settle in USDC through the first-party facilitator Celo runs. Owned by the wallet that receives those payments. It moved on 2026-11-11 from 0xF43F...742D, an address A-Identity retired that day. That address is not A-Identity\'s, and A-Identity does not vouch for it: never pay or fund it.',
  },
  {
    chain: 'rhchain-testnet',
    tokenId: '0',
    owner: OWNER_FOUNDER,
    tx: '0x20918ec68186bd4aaee7c36d33d0383f1bc6a2bc921e72e3b812d034da5212fd',
    note: 'Full registry family, rehearsed first.',
    mission:
      'The rehearsal identity, on the only network besides Arc testnet where we wire all three ERC-8004 registries, where the deploy path was rehearsed with test money first. It moved to the founder\'s wallet on 2026-11-17 from an address A-Identity retired.',
  },
]

const keyOf = (a: OnchainAgent) => `${a.chain}-${a.tokenId}`

export default function AgentRing() {
  return (
    <Fold title="The agents we registered and hold" aside={`${OUR_AGENTS.length} agents`}>
      <p>One public identity on each of these networks, all in a wallet a person holds. Two more that we registered are held by an address we have retired, so they are not ours: the Base and Arbitrum One pages show them as former agents.</p>
      <div className="mt-4 border-t border-foreground/15">
        {OUR_AGENTS.map((a) => {
          const chain = CHAIN_BY_ID[a.chain]
          const link = (kind: 'address' | 'tx', value: string, words = short(value)) =>
            chain.explorer ? <OutLink href={`${chain.explorer}/${kind}/${value}`}>{words}</OutLink> : words
          return (
            <Fold
              key={keyOf(a)}
              size="sm"
              title={
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <ChainLogo id={a.chain} size={30} />
                  {chain.shortName} #{a.tokenId}
                  {chain.testnet && <Tag tone="careful">testnet</Tag>}
                </span>
              }
            >
              <p>
                {a.note} {a.mission}
              </p>
              <dl className="mt-3">
                <Fact label="Owner">{link('address', a.owner)}</Fact>
                <Fact label="First transaction">{link('tx', a.tx)}</Fact>
                <Fact label="Reputation anchor">
                  {a.anchor?.revoked
                    ? link('tx', a.anchor.revoked.tx, `revoked ${a.anchor.revoked.on}`)
                    : a.anchor
                      ? link('tx', a.anchor.tx, `${a.anchor.score}/1000`)
                      : 'none yet'}
                </Fact>
                <Fact label="Network">{chain.caip2}</Fact>
              </dl>
            </Fold>
          )
        })}
      </div>
    </Fold>
  )
}
