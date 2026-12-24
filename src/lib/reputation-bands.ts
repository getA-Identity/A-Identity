/**
 * The 0-1000 reputation banding, one copy.
 *
 * Four hand-synced copies of this banding used to live in the routes (Dashboard's
 * gradeOf, Explorer's grade, AgentId's LEVELS, Intro's LADDER), which is how a
 * threshold edited on one screen quietly stops matching the next.
 *
 * Reconciliation: the four copies were two internally consistent pairs, not one
 * drifted set. AgentId's LEVELS (the primary product surface) and Intro's LADDER
 * agreed verbatim on the level ladder (0/100/300/500/900); LEVELS is canonical and
 * is copied here unchanged. Dashboard and Explorer agreed verbatim on the credit
 * grade scale (200/350/500/650/800), which is deliberately a different reading of
 * the same score: a grade answers "how much does this score show now", a level
 * answers "how far has this agent come". Both scales live here so neither pair can drift again.
 *
 * A LEVEL SAYS ONLY WHAT ITS SCORE PROVES (mcp/src/reputation.ts). A public ID and time alone
 * reach 100, so that level may not speak of payments, and it may not be called verified: that is
 * the word for the separate identity check, which is no part of the score. No level changes what
 * an agent may spend, because owners set limits by hand.
 */

export type ReputationLevel = {
  /** Minimum score for the level. */
  threshold: number
  name: string
  /** Milestone row label on the Agent ID screen; empty for the base level. */
  milestone: string
  /** Tooltip copy for the milestone row; empty for the base level. */
  info: string
}

/** The reputation ladder: milestone names, level names, and what each one tells a reader. */
export const REPUTATION_LEVELS: readonly ReputationLevel[] = [
  { threshold: 0, name: 'Newcomer', milestone: '', info: '' },
  {
    threshold: 100,
    name: 'Started',
    milestone: 'First steps',
    info: 'Score 100 and up. The agent has been here for a while, often with a public ID. It may not have paid anything yet.',
  },
  {
    threshold: 300,
    name: 'Known',
    milestone: 'Known agent',
    info: 'Score 300 and up. Usually its first payments have arrived, with test money or real money. Below 500 our check never says OK to pay.',
  },
  {
    threshold: 500,
    name: 'Established',
    milestone: 'Established agent',
    info: 'Score 500 and up. From here our check can say OK to pay, if the agent also proved its wallet and we found nothing against it.',
  },
  {
    threshold: 900,
    name: 'Elite',
    milestone: 'Elite agent',
    info: 'Score 900 and up. The highest level. It takes recent payments that arrived, few that were refused, and time.',
  },
]

/** Index into REPUTATION_LEVELS of the highest level the score has reached. */
export function levelIndexOf(score: number): number {
  return REPUTATION_LEVELS.reduce((acc, l, i) => (score >= l.threshold ? i : acc), 0)
}

export type ReputationGrade = { label: string; tier: string }

/** The FICO-style credit grade scale, highest band first. */
export const REPUTATION_GRADES: readonly (ReputationGrade & { min: number })[] = [
  { min: 800, label: 'Excellent', tier: 'AAA' },
  { min: 650, label: 'Strong', tier: 'AA' },
  { min: 500, label: 'Good', tier: 'A' },
  { min: 350, label: 'Fair', tier: 'BBB' },
  { min: 200, label: 'Weak', tier: 'B' },
  { min: 0, label: 'Low', tier: 'C' },
]

/** Grade for a 0-1000 score. Anything below the lowest floor reads as the lowest band. */
export function gradeOf(score: number): ReputationGrade {
  return REPUTATION_GRADES.find((g) => score >= g.min) ?? REPUTATION_GRADES[REPUTATION_GRADES.length - 1]
}
