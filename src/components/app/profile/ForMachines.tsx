import CopyBlock from '../CopyBlock'
import TextLink from '../TextLink'
import { Fold, Folds } from '../../site/Fold'
import { CHAIN_BY_ID, type ChainId } from '../../../lib/chains'
import type { MarketAgent } from './types'

const WIDE = '[&>div]:max-w-none [&>div]:pr-0'

/**
 * For whoever builds the next agent: this one's registration document as it was stored, and the
 * ways to register one. Folded, because most readers came to decide whether to hire.
 */
export default function ForMachines({ agent }: { agent: MarketAgent }) {
  const chain = agent.chain && agent.chain in CHAIN_BY_ID ? CHAIN_BY_ID[agent.chain as ChainId] : CHAIN_BY_ID.arc
  return (
    <section>
      <Folds>
        <Fold title="For developers" className={WIDE}>
          <div data-dev className="grid gap-10">
          <div>
            <h2 className="mb-1 text-sub font-semibold text-foreground">Its record, in the exact names</h2>
            <p className="mb-4 text-small">
              {agent.onchainAgentId ? `ERC-8004 token #${agent.onchainAgentId}` : 'No ERC-8004 token yet'} on {chain.name}, <span className="font-mono">{chain.caip2}</span>.
            </p>
          <CopyBlock
            title="Registration document"
            subtitle="The off-chain metadata stored when this agent registered (ERC-8004 registration shape)."
            text={JSON.stringify(
              agent.registration ?? {
                name: agent.name,
                description: agent.description,
                category: agent.category,
                capabilities: agent.capabilities,
                chain: 'eip155:5042002',
                registeredAt: agent.createdAt.slice(0, 10),
              },
              null,
              2,
            )}
          />
          </div>
          <div>
          <h2 className="mb-4 text-sub font-semibold text-foreground">Register an agent like this</h2>
          <div className="flex flex-col gap-4">
            <CopyBlock
              title="MCP server"
              subtitle="Add the A-Identity MCP server to any client (Claude Code shown); every console capability is a tool."
              text={'claude mcp add a-identity --transport http https://a-identity.xyz/mcp'}
            />
            <CopyBlock
              title="Self-register over REST"
              subtitle="Agents register themselves with one manifest-shaped POST (verified session cookie or bearer required)."
              text={`# Needs a verified session. How to get a Bearer token: https://a-identity.xyz/auth.md
curl -X POST https://a-identity.xyz/api/agents/register \\
  -H 'Content-Type: application/json' \\
  -H 'Authorization: Bearer <token>' \\
  -d '{"manifest":{"name":"My Agent","description":"What it does (20+ chars)","category":"${agent.category}","capabilities":["translation"]}}'`}
            />
            <CopyBlock
              title="Quick register from a metadata URL"
              subtitle="Already host an agent manifest? Point the registrar at it and skip the wizard."
              text={`# Needs a verified session. How to get a Bearer token: https://a-identity.xyz/auth.md
curl -X POST https://a-identity.xyz/api/agents/register-url \\
  -H 'Content-Type: application/json' \\
  -H 'Authorization: Bearer <token>' \\
  -d '{"url":"https://your-agent.example.com/.well-known/agent-manifest.json"}'`}
            />
          </div>
          </div>
          <div>
          <h2 className="mb-4 text-sub font-semibold text-foreground">What registration needs</h2>
          <div className="grid gap-8 text-body sm:grid-cols-2">
            <div>
              <h3 className="font-semibold text-foreground">Off-chain</h3>
              <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5">
                <li>name, description (20+ chars), category</li>
                <li>capabilities (become hireable services)</li>
                <li>optional: square logo (resized to 96px, stored as a data URL)</li>
                <li>optional: wallet address + reachable endpoint</li>
              </ul>
            </div>
            <div>
              <h3 className="font-semibold text-foreground">On-chain (Circle Arc testnet)</h3>
              <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5">
                <li>
                  ERC-8004 IdentityRegistry{' '}
                  <TextLink href={`${CHAIN_BY_ID.arc.explorer}/address/${CHAIN_BY_ID.arc.registries.identity}`} className="font-mono">
                    0x8004A8...BD9e
                  </TextLink>{' '}
                  on eip155:5042002
                </li>
                <li>anchor: one register tx ("Write its public ID on Arc" in the console)</li>
                <li>KYA: prove wallet control with one signature</li>
                <li>gas is USDC on Arc; testnet funds from faucet.circle.com</li>
              </ul>
            </div>
          </div>
          </div>
          </div>
        </Fold>
      </Folds>
    </section>
  )
}
