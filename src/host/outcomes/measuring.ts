/**
 * Measuring one outcome: compare the treatment window against the registered
 * baseline, on the same `taskClass`, and classify the result as improved,
 * worsened, neutral, confounded, or expired (architecture §3.4.3, §2.1 R2/R12).
 *
 * The metric comes from the hypothesis (`outcome.expectedMetric`), never from a
 * guess based on the change type, and the verdict respects the metric's good
 * direction: for a `down` metric a NEGATIVE delta is the improvement.
 *
 * @module dsh-evolve/host/outcomes/measuring
 */

import type { MetricKey, OutcomeRecord, OutcomeResult } from '../ledger/domain.ts'
import type { MetricWindow } from '../metrics/aggregator.ts'
import { posteriorFromDelta } from './significance.ts'

/** The verdict threshold: a delta below this percentage is neutral. */
export const NEUTRAL_BAND_PCT = 2

/** What measuring needs. */
export interface MeasureInput {
  outcome: OutcomeRecord
  /** The current window of the same task class, when the session still runs. */
  currentWindow: MetricWindow | undefined
  /** Change ids applied inside the treatment window, excluding this outcome's. */
  otherChangeIds: readonly string[]
  /** The prior posterior parameters of the change type and target. */
  prior: { alpha: number; beta: number }
}

/** The measurement result. */
export interface MeasureResult {
  status: OutcomeRecord['status']
  result?: OutcomeResult
  confoundedBy?: string[]
  /** The treatment window extended to the current turn count. */
  treatmentWindow?: { startSeq: number; endSeq: number }
}

/**
 * The verdict of a percentage delta, given the metric's good direction.
 * @param deltaPct - the percentage change of the metric.
 * @param direction - `up` when a higher value is better, `down` when lower is.
 * @returns improved, worsened, or neutral.
 */
export function verdictOf(deltaPct: number, direction: 'up' | 'down' = 'up'): OutcomeResult['verdict'] {
  const improved = direction === 'up'
    ? deltaPct >= NEUTRAL_BAND_PCT
    : deltaPct <= -NEUTRAL_BAND_PCT
  const worsened = direction === 'up'
    ? deltaPct <= -NEUTRAL_BAND_PCT
    : deltaPct >= NEUTRAL_BAND_PCT
  if (improved) return 'improved'
  if (worsened) return 'worsened'
  return 'neutral'
}

/**
 * Measure one outcome.
 * @param input - the measurement input.
 * @returns the new status, the result when measured, and any confounders.
 */
export function measureOutcome(input: MeasureInput): MeasureResult {
  const { outcome, currentWindow, otherChangeIds, prior } = input
  if (otherChangeIds.length > 0) {
    return { status: 'confounded', confoundedBy: [...otherChangeIds] }
  }
  if (currentWindow === undefined) return { status: 'expired' }

  // A record written before `expectedMetric` existed cannot be measured on a
  // guessed metric: it is expired so it never pollutes a posterior.
  const metric: MetricKey | undefined = outcome.expectedMetric
  if (metric === undefined) return { status: 'expired' }

  const baseline = outcome.baselineWindow.metrics[metric]
  const treatment = currentWindow.metrics[metric]
  if (baseline === undefined || treatment === undefined) return { status: 'expired' }

  const delta = treatment - baseline
  const deltaPct = baseline === 0 ? 0 : (delta / baseline) * 100
  const posterior = posteriorFromDelta(prior.alpha, prior.beta, delta)
  const verdict = verdictOf(deltaPct, outcome.expectedDirection ?? 'up')
  return {
    status: 'measured',
    treatmentWindow: {
      startSeq: outcome.treatmentWindow?.startSeq ?? outcome.baselineWindow.endSeq,
      endSeq: currentWindow.counts.turns,
    },
    result: {
      metric,
      baseline,
      treatment,
      delta,
      deltaPct,
      significance: posterior.mean,
      n: currentWindow.counts.turns,
      verdict,
    },
  }
}
