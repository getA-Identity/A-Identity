/**
 * The words of the owner's wallet path on /app/vault/stellar: creating a vault, adding money to
 * one, the real-money box, and what is left when our server does not answer.
 *
 * Kept here so a sentence said in two places is one sentence: the form and its review screen, the
 * vault page and the Limits screen. The four real-money facts are in mainnet-ack.ts, beside the
 * tick the signing code reads; the refusals of a built request are in vault.ts and vault-tx.ts.
 *
 * Plain words on purpose. What only a developer needs (a function name, a build, an address of
 * the money) is said in the part marked for developers on each screen.
 */

/** Which money a network carries, for a button of the network switch. */
export const NETWORK_CHOICE = { test: 'Test money', real: 'Real money' } as const

export const CREATE = {
  title: 'Create your own vault',
  about:
    'The account in your wallet creates the vault, pays the network fee and becomes its owner. We hold no key for it, and nothing here goes through our server: your browser sends it to the Stellar network itself.',
  connectFirst: 'Connect a Stellar wallet above first. Its account will own the vault.',
  ownerLabel: 'Owner (the account in your wallet)',
  ownerAbout: 'The owner sets the limits, freezes the vault and takes money out. It can never be changed after the vault is created.',
  agentLabel: "Agent's key (the account your agent pays with)",
  agentAbout:
    'This key can only pay, and only inside the limits below. It cannot change a limit, unfreeze the vault or take money out. It must be a different account from yours.',
  check: 'Check and show the fee',
  reviewTitle: 'Review before your wallet opens',
  confirm: 'Create the vault in my wallet',
  walletShows: 'Your wallet shows the same request and the fee before anything is signed.',
  next: (sym: string) =>
    `Next, the approved list. Approve each receiver the agent may pay, then switch the list on. Until it is on, the agent's key can pay any address inside the two limits. The vault holds nothing yet: open it and add ${sym} when you are ready.`,
  receiverLabel: 'A receiver the agent may pay',
  receiverInvalid: 'Enter a Stellar address. It starts with G or C and is 56 characters long.',
  approve: 'Approve this receiver',
  listOn: 'Switch the approved list on',
  listIsOn: 'The approved list is on',
  listNeedsOne: 'Approve at least one receiver first: a list with nobody on it refuses every payment.',
  open: 'Open this vault',
  /** With real money, what this page will and will not create. */
  realLimits: (dailyCap: string, perPayment: string, sym: string) =>
    `With real money this page creates vaults with at most ${dailyCap} ${sym} a day and ${perPayment} ${sym} a payment.`,
} as const

export const DEPOSIT = {
  about: (sym: string) => `Sends ${sym} from the account in your wallet into the vault. Anyone can add money. Only the owner can take it out.`,
  how: 'One transfer from your account to the vault. Your browser builds it, your wallet signs it, and it goes to the Stellar network itself, so it needs no sign-in and no server of ours.',
  notOwner: "You are not this vault's owner. Money you add can only be taken out by the owner.",
  realMoney: (sym: string) => `This is real ${sym}, and it leaves your account when the transfer arrives.`,
  readAgain: 'Read the balance again',
  reviewAbout: 'Review builds the exact transfer, tries it without sending it, and shows the network fee. Nothing is signed until you confirm on the next screen.',
  afterwards: "Once it arrives, only the vault's owner can take the money out.",
} as const

/** Said wherever a real-money step waits for the box. */
export const TICK_FIRST = 'Tick the real-money box above first.'

export const REAL_MONEY_BOX = {
  title: 'This is real money. Read this before you sign.',
  tick: 'I have read these four points and I am signing with real money.',
  about:
    'Nothing is signed with real money until this box is ticked, and nothing is ever signed without your wallet showing the request first. The tick lasts until you reload this page.',
} as const

export const FALLBACK = {
  title: 'Read straight from Stellar, without our server',
  about: 'Our server did not answer, so this browser asked the Stellar network itself. The owner can still freeze the vault from here.',
  reading: 'Asking the Stellar network who owns this vault and whether it is frozen...',
  connect: 'Connect the owner wallet above to freeze or unfreeze from here.',
} as const

export const FREEZE_DIRECT = {
  title: 'Freeze without signing in',
  about: 'A freeze needs no sign-in and no server of ours: your browser builds it, your wallet signs it, and it goes to the Stellar network itself.',
} as const

/** The owner block of the vault page, for a vault that holds real money. */
export const REAL_MONEY_OWNER = {
  firstVersion: (version: string | undefined) =>
    `This vault holds real money and runs the first version of our vault code${version ? ` (${version})` : ''}. Its owner is a shared account that takes more than one signature, so no single wallet can sign for it. This page only shows it and offers no controls, whoever is connected.`,
  notOwner: 'This vault holds real money. Only its owner account can act on it, so this page only shows it here.',
  asking: 'Asking the Stellar network itself who the owner is, before any control is shown...',
  unread: (reason: string) => `The owner could not be read from the Stellar network just now (${reason}), so no control is offered.`,
  askAgain: 'Ask again',
  another: 'The Stellar network itself names a different owner than the one shown above, so no control is offered.',
  confirmed: 'The Stellar network confirms it: this browser asked it directly who the owner is, and it answered this account.',
  untilTicked: 'The controls appear once the box above is ticked.',
  limits: (dailyCap: string, perPayment: string, sym: string) =>
    `Real money: this page sets a daily limit of at most ${dailyCap} ${sym} and a single payment of at most ${perPayment} ${sym}.`,
} as const
