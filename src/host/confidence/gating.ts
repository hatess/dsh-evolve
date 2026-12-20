/**
 * Auto gating: when a change may apply itself, when the loop should explore
 * instead of exploiting, and when a measured regression triggers an automatic
 * rollback (architecture §3.3.4, §2.1 R9/R10).
 *
 * @module dsh-evolve/host/confidence/gating
 */

import type { Mode, Policy, PosteriorRecord } from '../ledger/domain.ts'
import { autoEligible } from '../guard/policy.ts'

/** The effective mode for one change. */
export function decideMode(policy: Policy, posterior: PosteriorRecord | undefined): Mode {
  if (policy.mode !== 'auto') return policy.mode
  return autoEligible(policy, posterior) ? 'auto' : 'confirm'
}

/**
 * Whether the loop should explore this change instead of only exploiting known
 * good ones. epsilon-greedy over the policy's `explorationRate`.
 * @param policy - the policy.
 * @param posterior - the change's posterior, or `undefined` for a new one.
 * @param random - a `[0, 1)` source, injectable for tests.
 * @returns whether to explore.
 */
export function shouldExplore(policy: Policy, posterior: PosteriorRecord | undefined, random: () => number = Math.random): boolean {
  if (posterior === undefined) return true
  if (posterior.n === 0) return true
  return random() < policy.explorationRate
}

/**
 * Whether a measured regression should roll the change back automatically.
 * @param deltaPct - the measured percentage delta.
 * @param significance - the posterior probability of improvement.
 * @param threshold - the delta below which a rollback is triggered.
 * @returns whether to roll back.
 */
export function shouldAutoRollback(deltaPct: number, significance: number, threshold = -5): boolean {
  return deltaPct <= threshold && significance < 0.4
}

/** Human label of a posterior's auto state. */
export function autoStateLabel(record: PosteriorRecord | undefined): string {
  if (record === undefined) return 'prior'
  if (record.autoEligible) return 'auto_active'
  if (record.demotedAt !== undefined) return 'demoted'
  return record.n === 0 ? 'prior' : 'observing'
}
