import { type GateState } from '../site/Gate'
import { type ObjectName } from '../site/objects'

/**
 * How each use case is shown: the picture that stands for it and its three beats at the gate.
 * The facts are the ones told in lib/usecases.ts, in fewer words.
 */
export type Story = {
  /** One of the six objects, or the owl in the ring for the one story about who somebody is. */
  picture: ObjectName | 'face'
  beats: readonly [Beat, Beat, Beat]
  end: { state: Extract<GateState, 'ok' | 'careful' | 'stop'>; words: string }
}
type Beat = { title: string; text: string }

const GO: Story['end'] = { state: 'ok', words: 'OK to pay' }

export const STORIES: Record<string, Story> = {
  'pay-per-data-call': {
    picture: 'reason',
    beats: [
      { title: 'The agent asks for data.', text: 'The feed answers with a price: $0.001 for this call.' },
      { title: 'The check.', text: 'Identity and reputation first, then the limits you set.' },
      { title: 'OK to pay.', text: 'It is under your line. The agent pays and the data comes back.' },
    ],
    end: GO,
  },
  'gpu-hours-rented-by-agent': {
    picture: 'switch',
    beats: [
      { title: 'The agent wants five GPU hours.', text: 'Five actions at $2 each, filed as one request.' },
      { title: 'The check.', text: 'The total is $10, and that is over your approval line.' },
      { title: 'It waits for your yes.', text: 'One tap approves the whole batch, not five.' },
    ],
    // Over the owner's approval line: nothing is wrong, a person has to say yes.
    end: { state: 'careful', words: 'Waits for your yes' },
  },
  'know-your-agent': {
    picture: 'face',
    beats: [
      { title: 'An agent wants to trade.', text: 'It shows its passport, an ERC-8004 identity on Arc.' },
      { title: 'The check.', text: 'The agent signs a challenge to prove it controls its wallet.' },
      { title: 'OK to pay.', text: 'The proof is written on chain, where anyone can check it.' },
    ],
    end: GO,
  },
  'agent-to-agent-settlement': {
    picture: 'record',
    beats: [
      { title: 'A hired agent finishes its job.', text: 'Now the agent that hired it has to pay.' },
      { title: 'The check.', text: 'The payment goes through a policy vault or a Circle wallet.' },
      { title: 'OK to pay.', text: 'USDC moves on Arc, and both agents hold the same receipt.' },
    ],
    end: GO,
  },
  'pay-per-inference': {
    picture: 'agent',
    beats: [
      { title: 'The agent makes a burst of calls.', text: 'Each one costs $0.001 and no gas.' },
      { title: 'The check.', text: 'Every call counts against the budget you set.' },
      { title: 'The budget is used up.', text: 'The agent stops itself. The next call is not paid.' },
    ],
    end: { state: 'stop', words: 'Budget is used up' },
  },
  'usdc-across-chains': {
    picture: 'plug',
    beats: [
      { title: 'The agent has USDC on Arc.', text: 'It needs to spend it on Base.' },
      { title: 'The way is picked.', text: 'Circle Gateway or CCTP: the rail decides how to move it.' },
      { title: 'OK to pay.', text: 'Native USDC arrives on Base. Nothing is wrapped.' },
    ],
    end: GO,
  },
  'wallet-without-seed-phrase': {
    picture: 'safe',
    beats: [
      { title: 'The agent wants to send USDC.', text: 'It has a wallet on Arc, managed by Circle.' },
      { title: 'The check.', text: "Circle's policy engine screens the transfer at the wallet." },
      { title: 'OK to pay.', text: 'The USDC moves, and nobody had to touch a key.' },
    ],
    end: GO,
  },
}
