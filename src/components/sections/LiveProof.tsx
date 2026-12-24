import { Stop } from '../proof/parts'
import AgentCards from '../site/AgentCards'
import { Band, BandHead } from '../site/Band'
import { Figures } from '../site/Figures'
import { Folds } from '../site/Fold'
import SettlementTicker from './SettlementTicker'

// Hand-maintained and therefore easy to let rot, so every number here is pinned by
// mcp/src/frontend-stats.test.ts against the code that produces it. The settlement count is the
// X Layer record alone: Celo's count comes from a live log, so a sum of the two would be a number
// nothing in the repository could reproduce. All 120 came from our own buyer wallet
// (mcp/src/asp/proof.ts names it), and the note says so.
const STATS = [
  { n: 120, k: '120', v: 'payments on X Layer', sub: 'A closed record, all from our own buyer wallet' },
  { n: null, k: '#0', v: 'the first number on a public list', sub: 'Our agent on Robinhood Chain, with real money' },
  { n: 2853, k: '2853', v: 'tests, all green', sub: 'On our own code' },
] as const

/**
 * The part of the record that does not change from minute to minute: a closed list of payments,
 * the agents we hold, and how many tests stand behind the code. It sits under the live numbers
 * on /proof, so that a fixed number is never taken for a live one.
 */
export default function LiveProof() {
  return (
    <>
      <Band id="fixed" tone="ink" stand>
        <BandHead title="Numbers that stand still." lede="These are not live. They are fixed records, and each one can be checked." />
        <Figures from="right" label="Fixed records" items={STATS.map((s, i) => ({ value: s.n === null ? s.k : s.n.toLocaleString('en-US'), label: s.v, note: s.n === null ? <span data-names>{s.sub}</span> : s.sub, tone: i === 0 ? 'accent' : 'card' }))} />
      </Band>
      <AgentCards />
      <Stop id="records" tone="white" title="Open the record." text={<p>The closed list of payments.</p>}>
        <Folds>
          <SettlementTicker total={STATS[0].n} />
        </Folds>
      </Stop>
    </>
  )
}
