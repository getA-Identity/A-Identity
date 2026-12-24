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
  /** What the gate asks before it looks, where the question is not ours: "Who gets it?" belongs to our check only. */
  asks?: string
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
      { title: 'OK to pay.', text: 'The price is inside the limits. The agent pays and gets its data.' },
    ],
    end: GO,
  },
  'gpu-hours-rented-by-agent': {
    picture: 'switch',
    beats: [
      { title: 'The agent wants a server for five hours.', text: 'Five payments of $2, filed as one request.' },
      { title: 'The limits are checked.', text: 'The total is $10, more than this owner allows without asking.' },
      { title: 'It waits for a person.', text: 'One tap says yes to all five.' },
    ],
    asks: 'How much is it?',
    // Above the amount from which a person has to approve: nothing is wrong, a person has to say yes.
    end: { state: 'careful', words: 'Waits for a person' },
  },
  'know-your-agent': {
    picture: 'face',
    beats: [
      { title: 'An agent wants to trade.', text: 'It shows its public ID on Arc.' },
      { title: 'We check who it is.', text: 'It signs a message to prove that it controls its wallet.' },
      { title: 'OK to pay.', text: 'It proved its wallet, and its record is long enough. The proof is public.' },
    ],
    end: GO,
  },
  'agent-to-agent-settlement': {
    picture: 'record',
    beats: [
      { title: 'A hired agent finishes its job.', text: 'Now the agent that hired it has to pay.' },
      { title: 'We check who gets the money.', text: 'Then the payment is compared with the limits.' },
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
    asks: 'How much is it?',
    end: { state: 'stop', words: 'Budget is used up' },
  },
  'usdc-across-chains': {
    picture: 'plug',
    beats: [
      { title: 'The agent has USDC on Arc.', text: 'The seller takes USDC on Base.' },
      { title: 'The way is picked.', text: 'Circle has two ways to move it. The agent does not have to choose.' },
      { title: 'The USDC arrives.', text: 'It is the same USDC, now on Base.' },
    ],
    asks: 'Which way?',
    end: { state: 'ok', words: 'It arrived' },
  },
  'wallet-without-seed-phrase': {
    picture: 'safe',
    beats: [
      { title: 'The agent wants to send USDC.', text: 'It has a wallet on Arc. Circle keeps the keys.' },
      { title: 'Circle looks at the transfer.', text: 'Is the receiver on a blocked list? Is the wallet frozen? Who gets the money is a separate question. That one is ours.' },
      { title: 'Circle lets it through.', text: 'The USDC moves, and nobody had to touch a key.' },
    ],
    asks: 'May it leave?',
    end: { state: 'ok', words: 'Circle says yes' },
  },
}
