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
import { measureOutcome } from './measuring.ts'

/** Register one outcome observation for an applied change. */
export function registerOutcome(
  ledger: Ledger,
  changeSet: ChangeSet,
  baseline: MetricWindow | undefined,
  taskClass: string,
  now: number,
): OutcomeRecord {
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
      : { startSeq: 0, endSeq: baseline.counts.turns, metrics: baseline.metrics, si: baseline.si },
    treatmentWindow: null,
    status: 'registered',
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
      ...measured.status === 'measured' ? { measuredAt: now } : {},
    }
    if (next.status !== outcome.status || next.result !== undefined) {
      void ledger.putOutcome(next)
      settled.push(next)
    }
  }
  return settled
}
