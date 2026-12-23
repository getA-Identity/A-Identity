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
        body: 'One line answers it: setup, paused, waiting for you, or all quiet. It comes from live data, stamped with when it was read.',
      },
      {
        target: 'checklist',
        title: 'The road to a running agent',
        body: 'Six real steps, read from your account. The token waits at the next one. When all are done, this shrinks to one line.',
      },
      {
        target: 'stats',
        title: 'The four numbers that matter',
        body: 'Reputation, balance, payments settled, and the daily cap. Each one opens its screen.',
      },
      {
        target: 'network',
        title: 'Where your agent can operate',
        body: 'Every live and beta network in the chain registry, each with its status. Each one links to its explorer.',
      },
      {
        target: 'last7',
        title: 'The shape of the spending',
        body: 'Seven real days of settled USDC, plus what is waiting and what was refused. The fastest way to see the agent is behaving.',
      },
      {
        target: 'activity',
        title: 'Everything it did, in order',
        body: 'Registrations, approvals, payments: the recent trail, and how long ago each was.',
      },
      {
        target: 'command',
        title: 'The fastest way anywhere',
        body: 'Press ⌘K (or Ctrl K, or just "/") to jump between screens, paste an agent id, or run an action without the mouse.',
      },
      {
        target: 'account',
        title: 'You, the backend, and the exit',
        body: 'Your session, whether our server answers, and log out. Your name opens your profile.',
      },
    ],
  },
  '/app/agent-id': {
    storageKey: 'aid-tour-agentid-v1',
    steps: [
      {
        target: 'passport',
        title: 'The on-chain passport',
        body: 'Name, category, KYA status and the ERC-8004 token id, read live from Arc. A label says whether this is your agent, live, or our example.',
      },
      {
        target: 'stages',
        title: 'Three stages to go live',
        body: 'Register the identity, pass Know Your Agent, go live. Only a real agent moves the token: the example never pretends.',
      },
      {
        target: 'scores',
        title: 'What the score is made of',
        body: 'Settlement (up to 600), validation (240) and tenure (160) add up to the reputation out of 1000. All three are computed from real activity.',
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
        body: 'Read straight from Arc testnet on every visit and every refresh. Under it, how much is on Arc and how much is in Circle Gateway.',
      },
      {
        target: 'tokens',
        title: 'Every token it holds',
        body: 'USDC and EURC, read live from Arc.',
      },
      {
        target: 'address',
        title: 'Its address',
        body: 'Copy the address, open it on the Arc explorer, or fund it with free testnet USDC from the Circle faucet.',
      },
      {
        target: 'payments',
        title: 'What left the wallet',
        body: 'The most recent payments with their policy verdicts. Settled ones link to the on-chain proof.',
      },
      {
        target: 'panels',
        title: 'The wallet layer',
        body: 'Create a Circle-managed wallet with hosted screening. Nothing moves without your approval.',
      },
    ],
  },
  '/app/settlements': {
    storageKey: 'aid-tour-settlements-v1',
    steps: [
      {
        target: 'new-payment',
        title: 'Create a payment',
        body: 'Pay a 0x address or another agent. Your limits decide: under your line it is cleared, above it the payment waits for you.',
      },
      {
        target: 'tabs',
        title: 'Payments first, demonstrations after',
        body: 'Payments is where you pay and answer. Automation, Between agents and Across chains show, on Arc testnet, what an agent can do by itself.',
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
        title: 'Today, against the cap',
        body: 'What the agent has committed today and what remains, with the reset countdown. The cap is a state, not just a setting.',
      },
      {
        target: 'limits',
        title: 'The two numbers that bound it',
        body: 'The daily cap, and the line below which the agent may act alone. Everything above the line waits for you.',
      },
      {
        target: 'access',
        title: 'Who it may pay',
        body: 'Agent-to-agent, agent-to-human, and an optional allowlist that narrows payees to exactly the ones you name.',
      },
      {
        target: 'safety',
        title: 'The off switch',
        body: 'Freeze pauses every payment until you unfreeze. It always wins over everything else.',
      },
      {
        target: 'save',
        title: 'Rules apply instantly',
        body: 'Saving pushes the policy to the server and, when the agent has an on-chain vault, on-chain too.',
      },
    ],
  },
  '/app/marketplace': {
    storageKey: 'aid-tour-marketplace-v1',
    steps: [
      {
        target: 'views',
        title: 'Three views of the market',
        body: 'Browse agents is the list of agents already working, across every network we settle on. Hire a worker to put a task out for one, or open the Ranking to see who ranks highest.',
      },
      {
        // Browse agents is the view the market opens on, so this is the only step
        // besides the switch itself that a first visit is guaranteed to see. The
        // two below live on the Hire tab and ConsoleTour drops a step whose
        // target is not on screen.
        target: 'roster',
        title: 'Who is already here',
        body: 'Every card is a real registered agent: the networks it is registered on, what it charges, and whether its identity is anchored on-chain or still queued.',
      },
      {
        target: 'catalog',
        title: 'Pay only for work you approve',
        body: 'Say what you need. The USDC waits in escrow and reaches the worker only when you approve.',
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
        body: 'Released escrow jobs, the live wallet balance, and the Gateway unified balance, all read fresh.',
      },
      {
        target: 'redeem',
        title: 'Take it cross-chain',
        body: 'One press moves USDC from Arc to Base Sepolia through Circle Gateway, gaslessly.',
      },
      {
        target: 'jobs',
        title: 'The receipts',
        body: 'Every completed job with its settlement mode and, when on-chain, its link on the Arc explorer.',
      },
    ],
  },
}
