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
      { title: 'The agent asks for data.', text: 'The data service names its price: $0.001.' },
      { title: 'We check who gets the money.', text: 'Who it is and how it behaved. Then the limits.' },
      { title: 'OK to pay.', text: "It is under the owner's line. The agent pays and gets its data." },
    ],
    end: GO,
  },
  'gpu-hours-rented-by-agent': {
    picture: 'switch',
    beats: [
      { title: 'The agent wants a server for five hours.', text: 'Five payments of $2, filed as one request.' },
      { title: 'The limits are checked.', text: "The total is $10, and that is over the owner's line." },
      { title: 'It waits for a person.', text: 'One tap says yes to all five.' },
    ],
    // Over the owner's approval line: nothing is wrong, a person has to say yes.
    end: { state: 'careful', words: 'Waits for a person' },
  },
  'know-your-agent': {
    picture: 'face',
    beats: [
      { title: 'An agent wants to trade.', text: 'It shows its public ID on Arc.' },
      { title: 'We check who it is.', text: 'It signs a message to prove that it controls its wallet.' },
      { title: 'OK to pay.', text: 'The proof is public. Anyone can look it up.' },
    ],
    end: GO,
  },
  'agent-to-agent-settlement': {
    picture: 'record',
    beats: [
      { title: 'A hired agent finishes its job.', text: 'Now the agent that hired it has to pay.' },
      { title: 'We check who gets the money.', text: 'Then the payment is held against the limits.' },
      { title: 'OK to pay.', text: 'The USDC arrives on Arc, and both agents get the same receipt.' },
    ],
    end: GO,
  },
  'pay-per-inference': {
    picture: 'agent',
    beats: [
      { title: 'The agent asks an AI model many questions.', text: 'Each answer costs $0.001, with no network fee.' },
      { title: 'The budget is checked.', text: 'Every answer counts against what the owner set.' },
      { title: 'The budget is used up.', text: 'The agent stops itself. The next answer is not paid.' },
    ],
    end: { state: 'stop', words: 'Budget is used up' },
  },
  'usdc-across-chains': {
    picture: 'plug',
    beats: [
      { title: 'The agent has USDC on Arc.', text: 'The seller takes USDC on Base.' },
      { title: 'The way is picked.', text: 'Circle has two ways to move it. The agent does not have to choose.' },
      { title: 'OK to pay.', text: 'The same USDC arrives on Base.' },
    ],
    end: GO,
  },
  'wallet-without-seed-phrase': {
    picture: 'safe',
    beats: [
      { title: 'The agent wants to send USDC.', text: 'It has a wallet on Arc. Circle keeps the keys.' },
      { title: 'Circle looks at the transfer.', text: 'Is the receiver on a blocked list? Is the wallet frozen?' },
      { title: 'OK to pay.', text: 'The USDC moves, and nobody had to touch a key.' },
    ],
    end: GO,
  },
}
