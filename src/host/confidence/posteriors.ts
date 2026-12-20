/**
 * Posterior updates: fold each measured outcome into the Beta posterior of its
 * `(changeType × targetId)`, decay stale posteriors toward the prior, and
 * recompute auto eligibility (architecture §3.4.4, §2.1 R8).
 *
 * @module dsh-evolve/host/confidence/posteriors
 */

import type { OutcomeRecord, PosteriorRecord } from '../ledger/domain.ts'
import type { Ledger } from '../ledger/store.ts'
import { autoEligible } from '../guard/policy.ts'
import { betaSummary, trendOf, updateBeta, welfordUpdate } from '../outcomes/significance.ts'

/** The prior posterior of a never-observed change type and target. */
export function priorPosterior(changeType: PosteriorRecord['changeType'], targetId: string, layer: PosteriorRecord['layer']): PosteriorRecord {
  const summary = betaSummary(1, 1)
  return {
    key: `${changeType}::${targetId}`,
    changeType,
    targetId,
    layer,
    alpha: 1,
    beta: 1,
    meanDeltaPct: 0,
    m2: 0,
    n: 0,
    mean: summary.mean,
    ci95: summary.ci95,
    trend: 'flat',
    autoEligible: false,
    lastObservedAt: 0,
    lastUpdatedAt: 0,
  }
}

/**
 * Decay a posterior toward the prior when it has not been observed recently.
 * @param record - the posterior.
 * @param now - the current timestamp.
 * @param halfLifeMs - the half-life in ms.
 * @returns the decayed posterior (the same object when nothing changed).
 */
export function decayPosterior(record: PosteriorRecord, now: number, halfLifeMs: number): PosteriorRecord {
  if (record.lastObservedAt === 0 || halfLifeMs <= 0) return record
  const elapsed = now - record.lastObservedAt
  if (elapsed <= 0) return record
  const factor = Math.pow(0.5, elapsed / halfLifeMs)
  if (factor >= 0.999) return record
  const alpha = 1 + (record.alpha - 1) * factor
  const beta = 1 + (record.beta - 1) * factor
  const summary = betaSummary(alpha, beta)
  return {
    ...record,
    alpha,
    beta,
    meanDeltaPct: record.meanDeltaPct * factor,
    m2: record.m2 * factor,
    n: record.n * factor,
    mean: summary.mean,
    ci95: summary.ci95,
    trend: trendOf(record.mean, summary.mean),
    lastUpdatedAt: now,
  }
}

/**
 * Fold one measured outcome into its posterior.
 * @param ledger - the ledger.
 * @param outcome - the measured outcome.
 * @param now - the update timestamp.
 * @returns the updated posterior, or `undefined` when the outcome is not measured.
 */
export function updatePosterior(ledger: Ledger, outcome: OutcomeRecord, now: number): PosteriorRecord | undefined {
  if (outcome.status !== 'measured' || outcome.result === undefined) return undefined
  const policy = ledger.readPolicy()
  const existing = ledger.getPosterior(`${outcome.changeType}::${outcome.targetId}`)
  const base = existing === undefined
    ? priorPosterior(outcome.changeType, outcome.targetId, outcome.layer)
    : decayPosterior(existing, now, policy.decayHalfLifeMs)
  const improved = outcome.result.verdict === 'improved'
  const worsened = outcome.result.verdict === 'worsened'
  const beta = improved || worsened
    ? updateBeta(base.alpha, base.beta, improved)
    : { alpha: base.alpha + 0.5, beta: base.beta + 0.5 }
  const welford = welfordUpdate({ mean: base.meanDeltaPct, m2: base.m2, n: base.n }, outcome.result.deltaPct)
  const summary = betaSummary(beta.alpha, beta.beta)
  const record: PosteriorRecord = {
    ...base,
    alpha: beta.alpha,
    beta: beta.beta,
    meanDeltaPct: welford.mean,
    m2: welford.m2,
    n: welford.n,
    mean: summary.mean,
    ci95: summary.ci95,
    trend: trendOf(base.mean, summary.mean),
    lastObservedAt: now,
    lastUpdatedAt: now,
  }
  record.autoEligible = autoEligible(policy, record)
  record.autoSince = record.autoEligible ? base.autoSince ?? now : undefined
  if (!record.autoEligible && base.autoEligible) {
    record.demotedAt = now
    record.demoteReason = 'posterior fell below the auto threshold'
  }
  return record
}

/**
 * Recompute auto eligibility for every posterior after a policy change.
 * @param ledger - the ledger.
 * @param now - the current timestamp.
 * @returns the updated posteriors.
 */
export function refreshEligibility(ledger: Ledger, now: number): PosteriorRecord[] {
  const policy = ledger.readPolicy()
  const updated: PosteriorRecord[] = []
  for (const record of ledger.listPosteriors()) {
    const eligible = autoEligible(policy, record)
    if (eligible === record.autoEligible) continue
    const next: PosteriorRecord = {
      ...record,
      autoEligible: eligible,
      ...eligible ? { autoSince: now } : { demotedAt: now, demoteReason: 'policy changed' },
      lastUpdatedAt: now,
    }
    void ledger.putPosterior(next)
    updated.push(next)
  }
  return updated
}
