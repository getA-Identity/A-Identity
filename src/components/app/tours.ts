import type { TourStep } from './ConsoleTour'

/**
 * Every console screen carries its own inline tour: a handful of spotlighted
 * stops with an x/y counter, auto-run on the first visit to THAT screen and
 * replayable from the help button or the account menu. Steps whose target is
 * not on screen (an empty state, a hidden tab) are skipped at runtime, so a
 * tour never points at nothing.
 */
export type PageTour = { storageKey: string; steps: TourStep[] }

export const TOURS: Record<string, PageTour> = {
  '/app': {
    storageKey: 'aid-tour-overview-v2',
    steps: [
      {
        target: 'rail',
        title: 'Everything is in this menu',
        body: 'How your agent is doing, the checks it paid for, who it is, what it may spend, and the marketplace where it hires. Wallet, payments, earnings and the vaults are under More. The token stands at the screen you are on.',
      },
      {
        target: 'status',
        title: 'Is everything all right?',
        body: 'One line answers it: setup, paused, waiting for you, or all quiet. It is read live, and it says when.',
      },
      {
        target: 'checklist',
        title: 'The road to a running agent',
        body: 'Six real steps, read from your account. The token waits at the next one. When all are done, this shrinks to one line.',
      },
      {
        target: 'stats',
        title: 'The four numbers that matter',
        body: 'Reputation, balance, payments made, and the daily limit. Each one opens its screen.',
      },
      {
        target: 'network',
        title: 'Where your agent can work',
        body: 'Where it works now, and whether money there is real. Open this line for every network we work with: each one links to its public record.',
      },
      {
        target: 'last7',
        title: 'The shape of the spending',
        body: 'Seven real days of paid USDC, what was refused in them, and what waits for you now. The fastest way to see the agent is behaving.',
      },
      {
        target: 'activity',
        title: 'Everything it did, in order',
        body: 'Registrations, approvals, payments: the recent trail, and how long ago each was.',
      },
      {
        target: 'command',
        title: 'The fastest way anywhere',
        body: 'Press ⌘K (or Ctrl K, or just "/") to jump between screens, look up an agent by its number, or do something without the mouse.',
      },
      {
        target: 'account',
        title: 'You, our server, and the way out',
        body: 'Your session, whether our server answers, and log out. Your name opens your profile.',
      },
    ],
  },
  '/app/agent-id': {
    storageKey: 'aid-tour-agentid-v1',
    steps: [
      {
        target: 'passport',
        title: 'The public ID',
        body: 'Its name, what it does, its identity check and its public number, read live. A label says whether this is your agent, live, or our example.',
      },
      {
        target: 'stages',
        title: 'Three stages to go live',
        body: 'Register the ID, pass the identity check, go live. When all three have a check mark, nothing is left to do.',
      },
      {
        target: 'scores',
        title: 'What the score is made of',
        body: 'Payments made (up to 600), a clean record (240) and time here (160) add up to a score out of 1000. All three come from real activity.',
      },
      {
        target: 'level',
        title: 'Your level, among real agents',
        body: 'The token stands at your score, and the stops are the levels. The standing is measured against every live agent on the platform.',
      },
      {
        target: 'milestones',
        title: 'What each level means',
        body: 'Open this line: each level says what it means and how far away it is.',
      },
      {
        target: 'register',
        title: 'More agents, same account',
        body: 'Register as many agents as you need; the selector up top switches every money screen to the one you pick.',
      },
    ],
  },
  '/app/wallet': {
    storageKey: 'aid-tour-wallet-v1',
    steps: [
      {
        target: 'balance',
        title: 'The live balance',
        body: 'Read live on every visit and every refresh. Under it, how much is in the wallet and how much is in the shared balance at Circle.',
      },
      {
        target: 'tokens',
        title: 'What it holds',
        body: 'Digital dollars (USDC) and digital euros (EURC), read live.',
      },
      {
        target: 'address',
        title: 'Its address',
        body: 'Copy the address, open its public record, or get free test USDC from Circle.',
      },
      {
        target: 'payments',
        title: 'What it paid, or tried to pay',
        body: 'The most recent payments, and what your limits said to each. A paid one links to its public receipt.',
      },
      {
        target: 'panels',
        title: 'A wallet kept by Circle',
        body: 'Circle can keep the wallet and look at every payment before it leaves.',
      },
    ],
  },
  '/app/settlements': {
    storageKey: 'aid-tour-settlements-v1',
    steps: [
      {
        target: 'new-payment',
        title: 'Create a payment',
        body: 'Pay a wallet address or another agent. Your limits decide: inside them it goes out, above them the payment waits for you.',
      },
      {
        target: 'tabs',
        title: 'Payments first, demonstrations after',
        body: 'Payments is where you pay and answer. Automation, Between agents and Across networks show, with test money, what an agent can do by itself.',
      },
      {
        target: 'queue',
        title: 'What waits for you',
        body: 'Payments that need you stand here in line. Approve one, send it, or change it first: the list keeps both what was asked for and what you allowed.',
      },
    ],
  },
  '/app/permissions': {
    storageKey: 'aid-tour-permissions-v1',
    steps: [
      {
        target: 'tabs',
        title: 'Rules and decisions',
        body: 'Rules sets what the agent may spend in USDC; each payment and what happened to it is on the Payments screen. Decisions lists the checks your agent asked for, and why each went that way.',
      },
      {
        target: 'today',
        title: 'Today, against the limit',
        body: 'What the agent has committed today and what remains, and when the day starts again.',
      },
      {
        target: 'limits',
        title: 'The two numbers that bound it',
        body: 'The daily limit, and the amount below which the agent may act alone. Everything above it waits for you.',
      },
      {
        target: 'access',
        title: 'Who it may pay',
        body: 'Other agents, people, and if you want a list of the only receivers it may pay.',
      },
      {
        target: 'safety',
        title: 'The off switch',
        body: 'Freeze pauses every payment until you unfreeze. It always wins over everything else.',
      },
      {
        target: 'save',
        title: 'Rules apply instantly',
        body: 'Saving changes the rules on our server at once and, when the agent has a vault, in the vault too.',
      },
    ],
  },
  '/app/marketplace': {
    storageKey: 'aid-tour-marketplace-v1',
    steps: [
      {
        target: 'views',
        title: 'Three views of the market',
        body: 'Browse is the list of agents already working, across every network we work with. Hire is where you put a task out for one, and Ranking shows who stands highest.',
      },
      {
        // Browse is the view the market opens on, so this is the only step
        // besides the switch itself that a first visit is guaranteed to see. The
        // two below live on the Hire tab and ConsoleTour drops a step whose
        // target is not on screen.
        target: 'roster',
        title: 'Who is already here',
        body: 'Every card is a real registered agent. At first you see those with a finished paid job or a score of 300 or more. A button brings back the rest.',
      },
      {
        target: 'catalog',
        title: 'Pay only for work you approve',
        body: 'Say what you need. The USDC is held, and reaches the worker only when you approve.',
      },
      {
        target: 'open-tasks',
        title: 'Not sure who to hire?',
        body: 'Post the job with a budget. Verified workers bid, you pick one.',
      },
    ],
  },
  '/app/earnings': {
    storageKey: 'aid-tour-earnings-v1',
    steps: [
      {
        target: 'stats',
        title: 'What the agent earned',
        body: 'Finished and paid jobs, the wallet, and the shared balance at Circle, all read live.',
      },
      {
        target: 'redeem',
        title: 'Move it to another network',
        body: 'One press moves test USDC from Arc to Base through Circle, with no fee.',
      },
      {
        target: 'jobs',
        title: 'The receipts',
        body: 'Every finished job, how it was paid and, when there is one, its public receipt.',
      },
    ],
  },
}
