/**
 * Distillation: a measured, improved outcome becomes one experience entry. Only
 * verified outcomes are distilled, so the injector never injects raw logs
 * (architecture §5.3 invariant 9, §2.1 R7).
 *
 * @module dsh-evolve/host/memory/distiller
 */

import type { OutcomeRecord, Policy } from '../ledger/domain.ts'
import type { Ledger } from '../ledger/store.ts'
import { createExperience } from './experiences.ts'

/** The posterior mean a distilled entry must reach. */
export const DISTILL_THRESHOLD = 0.6

/** The human summary of an outcome. */
function summarise(outcome: OutcomeRecord): string {
  const result = outcome.result
  if (result === undefined) return outcome.changeType
  const sign = result.deltaPct >= 0 ? '+' : ''
  return `${outcome.changeType} on ${outcome.targetId} moved ${result.metric} by ${sign}${result.deltaPct.toFixed(1)}% (n=${result.n})`
}

/**
 * Distill one measured outcome into an experience entry.
 * @param ledger - the ledger.
 * @param outcome - the measured outcome.
 * @param policy - the policy.
 * @param now - the distillation timestamp.
 * @returns the new entry, or `undefined` when the outcome is not worth keeping.
 */
export function distillOutcome(ledger: Ledger, outcome: OutcomeRecord, policy: Policy, now: number): import('../ledger/domain.ts').ExperienceRecord | undefined {
  if (outcome.status !== 'measured' || outcome.result === undefined) return undefined
  if (outcome.result.verdict !== 'improved') return undefined
  const posterior = ledger.getPosterior(`${outcome.changeType}::${outcome.targetId}`)
  const mean = posterior?.mean ?? outcome.result.significance
  if (mean < DISTILL_THRESHOLD) return undefined
  const existing = ledger.listExperiences().find(entry => entry.posteriorKey === `${outcome.changeType}::${outcome.targetId}`)
  if (existing !== undefined) {
    return undefined
  }
  const entry = createExperience({
    layer: outcome.layer,
    kind: outcome.changeType,
    scope: { taskClass: outcome.taskClass },
    trigger: `当任务类别为 ${outcome.taskClass} 时`,
    content: summarise(outcome),
    evidence: { outcomeIds: [outcome.id], sessionIds: [] },
    posteriorKey: `${outcome.changeType}::${outcome.targetId}`,
    posteriorMean: mean,
    source: 'distilled',
    now,
  })
  void ledger.putExperience(entry)
  void policy
  return entry
}

/**
 * Distill every measured outcome that has not been distilled yet.
 * @param ledger - the ledger.
 * @param policy - the policy.
 * @param now - the distillation timestamp.
 * @returns the new entries.
 */
export function distillAll(ledger: Ledger, policy: Policy, now: number): import('../ledger/domain.ts').ExperienceRecord[] {
  const entries: import('../ledger/domain.ts').ExperienceRecord[] = []
  for (const outcome of ledger.listOutcomes()) {
    const entry = distillOutcome(ledger, outcome, policy, now)
    if (entry !== undefined) entries.push(entry)
  }
  return entries
}
