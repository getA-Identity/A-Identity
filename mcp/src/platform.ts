/**
 * A-Identity platform backend: agents, wallets, instructions, marketplace.
 *
 * The write side of the product, kept honest:
 *  - Wallets: two kinds. A keypair generated in the browser, whose private key this
 *    server never sees: we keep only the address. Or a hosted wallet (a Circle
 *    developer-controlled wallet, Arc testnet only): Circle holds the key, nobody is
 *    shown one, and this server instructs transfers from it within the owner's limits.
 *  - Balances: read live from the Arc testnet RPC (native USDC, 18 decimals).
 *  - Funding: a hosted wallet starts with a small amount of test USDC from the Arc
 *    testnet signer, within a per-account and a daily ceiling. A browser-key wallet is
 *    funded at the Circle faucet (faucet.circle.com); we link, a human clicks.
 *  - On-chain registration: prepared and queued. Broadcasting a transaction
 *    needs a funded key and a human, so it stays human-on-the-loop.
 *  - Instructions (pay / purchase / rental / batch): checked against the agent's
 *    permission policy. Under the auto-approve line they auto-approve; above it
 *    they wait for a human. Execution on testnet is simulated until a signer
 *    exists, and marked as such.
 *
 * State persists to mcp/data/platform.json so restarts keep the demo alive.
 */
export type { Permissions, VelocityPolicy, Service, PlatformAgent, PlatformUser, UserPasskey, Wallet, InstructionType, Instruction, State, FeedbackEntry } from './platform/core.js'
export { __resetPlatformStateForTests, initState, refreshPlatformState, normalizeSubject } from './platform/core.js'
export { recordWallet, assignWallet, getWalletBalance, createAgent, listPlatformAgents, walletControlProven, formerlyProvenAddress, recordProvesAddress, recordAtAddress, recordHoldsEvidence, reputationForQuery, updateAgentLogo, anchorAgentOnchain, sanitizeLogoUrl, MAX_LOGO_DATA_URL_CHARS, getUserProfile, updateUserAvatar, getUserWallets, linkUserWallet, unlinkUserWallet, subjectsLinkedToWallet, getUserPasskeys, storedPasskeysOf, webauthnUserIdOf, findPasskey, addUserPasskey, touchUserPasskey, removeUserPasskey, MAX_PASSKEYS_PER_ACCOUNT } from './platform/agents.js'
export type { PasskeySummary } from './platform/agents.js'
export { startKyaChallenge, verifyKya, getAgentKya, revokeAgentKya, startClaimChallenge, verifyAgentClaim, markImportedAgent } from './platform/kya.js'
export { startCirclePolicyChallenge, attestCirclePolicy, getCirclePolicyAttestation, circleAgentWalletFor, bandsFromPolicy, capBand, policyHashOf } from './platform/circle-policy.js'
export { provisionAgentVault, getAgentCirclePolicyPlan, getAgentVault, grantAgentSessionKey, provisionCircleWallet, hostedWalletStatus, sendStarterFunding, getAgentCircleWallet, getAgentTreasury, startAgentAutoYield, stopAgentAutoYield } from './platform/vault.js'
export type { VaultSyncResult } from './platform/vault.js'
export { sanitizeVelocity, updateAgentPermissions, agentPolicy } from './platform/permissions.js'
export { getAgentActionPolicy, updateAgentActionPolicy, checkAgentAction, recordAuditOutcome, listAgentAudits, registerAgentFromManifest, agentRegistration, setBadgeVisibility, agentBadge, platformTraction, guardrailSelfCheck, agentGuardrailProfile } from './platform/guardrail.js'
export type { RegistrationResult } from './platform/guardrail.js'
export { agentReputation } from './platform/reputation.js'
export { VELOCITY_COUNTED_STATUSES, countRecentActions, evaluateSpendPreflight, spendPreflight, createInstruction, rejectInstruction, approveInstruction, executeInstruction, listInstructions, listInstructionsForOwner, agentAccess, appLayerAudit, batchPaymentPlan, __setSettlementForTests } from './platform/instructions.js'
export type { SpendPreflightCode, SpendPreflightVaultError, SpendPreflight } from './platform/instructions.js'
export { followAgent, feedbackSummary, agentFeedback, addAgentFeedback, semanticSearchAgents, consumeSemanticQuota, marketplace, marketplaceLeaderboard, platformStats } from './platform/feed.js'
export { hireAgent, postOpenTask, bidOnTask, acceptBid, listOpenTasks, deliverTask, releaseTask, disputeTask, getTask, listTasksForClient, listTasksForAgent, marketplaceCatalog, listFundedTasksForAgents, deliverHouseTask, noteHouseTask, claimHouseCall, releaseHouseCall, countHouseCallsSince, escrowLocking, HOUSE_CALLS_PER_TASK } from './platform/tasks.js'
export { agentManifest, registerExternalAgent } from './platform/manifest.js'
