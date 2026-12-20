/**
 * Outcome observation: register one observation per application and advance
 * every open observation as new windows arrive. The observation advances
 * automatically; no human step is required (architecture §1.3, §3.3.3).
 *
 * @module dsh-evolve/host/outcomes/observer
 */

import type { OutcomeRecord } from '../ledger/domain.ts'
import type { Ledger } from '../ledger/store.ts'
import { nextId } from '../ledger/store.ts'
import type { MetricWindow } from '../metrics/aggregator.ts'
import type { ChangeSet } from '../proposal/changeset.ts'
import { priorPosterior, updatePosterior } from '../confidence/posteriors.ts'
import { measureOutcome } from './measuring.ts'

/** Register one outcome observation for an applied change. */
export function registerOutcome(
  ledger: Ledger,
  changeSet: ChangeSet,
  baseline: MetricWindow | undefined,
  taskClass: string,
  now: number,
): OutcomeRecord {
  const baselineEnd = baseline?.counts.turns ?? 0
  const record: OutcomeRecord = {
    id: nextId('outc'),
    changeId: changeSet.id,
    hypothesisId: changeSet.hypothesisId,
    changeType: changeSet.changeType,
    targetId: changeSet.targetId,
    layer: changeSet.layer,
    taskClass,
    baselineWindow: baseline === undefined
      ? { startSeq: 0, endSeq: 0, metrics: {}, si: 0 }
      : { startSeq: 0, endSeq: baselineEnd, metrics: baseline.metrics, si: baseline.si },
    treatmentWindow: { startSeq: baselineEnd, endSeq: baselineEnd },
    status: 'registered',
    expectedMetric: changeSet.expected.metric,
    expectedDirection: changeSet.expected.direction,
    expectedMinDeltaPct: changeSet.expected.minDeltaPct,
    registeredAt: now,
  }
  return record
}

/** The prior posterior parameters of one change type and target. */
function priorOf(ledger: Ledger, changeType: string, targetId: string): { alpha: number; beta: number } {
  const existing = ledger.getPosterior(`${changeType}::${targetId}`)
  return existing === undefined ? { alpha: 1, beta: 1 } : { alpha: existing.alpha, beta: existing.beta }
}

/**
 * Advance every open observation.
 * @param ledger - the ledger.
 * @param windows - the current windows, one per session.
 * @param now - the advance timestamp.
 * @returns the observations that reached a terminal status.
 */
export function advanceOutcomes(ledger: Ledger, windows: readonly MetricWindow[], now: number): OutcomeRecord[] {
  const settled: OutcomeRecord[] = []
  for (const outcome of ledger.listOutcomes()) {
    if (outcome.status !== 'registered' && outcome.status !== 'measuring') continue
    const current = windows.find(window => window.taskClass === outcome.taskClass)
    const otherChangeIds = ledger.listChanges()
      .filter(change => change.id !== outcome.changeId && change.appliedAt !== undefined && change.appliedAt > outcome.registeredAt)
      .map(change => change.id)
    const measured = measureOutcome({
      outcome,
      currentWindow: current,
      otherChangeIds,
      prior: priorOf(ledger, outcome.changeType, outcome.targetId),
    })
    const next: OutcomeRecord = {
      ...outcome,
      status: measured.status,
      ...measured.result === undefined ? {} : { result: measured.result },
      ...measured.confoundedBy === undefined ? {} : { confoundedBy: measured.confoundedBy },
      ...measured.treatmentWindow === undefined ? {} : { treatmentWindow: measured.treatmentWindow },
      ...measured.status === 'measured' ? { measuredAt: now } : {},
    }
    if (next.status !== outcome.status || next.result !== undefined) {
      void ledger.putOutcome(next)
      settled.push(next)
    }
  }
  return settled
}

/** What the legacy-outcome repair changed. */
export interface OutcomeRepair {
  /** Outcomes marked `expired` because they predate `expectedMetric`. */
  expired: number
  /** Posteriors rebuilt from the remaining valid measurements. */
  rebuilt: number
}

/**
 * Repair outcomes written before `expectedMetric` existed.
 *
 * Those records were measured on a metric guessed from the change type, which
 * for a `down` metric is usually the wrong one, so their verdicts are
 * meaningless. They are marked `expired`, and every posterior is rebuilt from
 * the remaining valid measurements so the wrong verdicts stop polluting them.
 *
 * Idempotent: when no legacy outcome exists it does nothing.
 *
 * @param ledger - the ledger.
 * @param now - the repair timestamp.
 * @returns what changed.
 */
export function repairOutcomes(ledger: Ledger, now: number): OutcomeRepair {
  const legacy = ledger.listOutcomes().filter(outcome => outcome.status === 'measured' && outcome.expectedMetric === undefined)
  if (legacy.length === 0) return { expired: 0, rebuilt: 0 }
  for (const outcome of legacy) {
    void ledger.putOutcome({ ...outcome, status: 'expired' })
  }
  for (const posterior of ledger.listPosteriors()) {
    void ledger.putPosterior(priorPosterior(posterior.changeType, posterior.targetId, posterior.layer))
  }
  const valid = ledger.listOutcomes()
    .filter(outcome => outcome.status === 'measured' && outcome.expectedMetric !== undefined)
    .sort((left, right) => (left.measuredAt ?? 0) - (right.measuredAt ?? 0))
  let rebuilt = 0
  for (const outcome of valid) {
    const updated = updatePosterior(ledger, outcome, now)
    if (updated !== undefined) {
      void ledger.putPosterior(updated)
      rebuilt += 1
    }
  }
  return { expired: legacy.length, rebuilt }
}
