/**
 * Measuring one outcome: compare the treatment window against the registered
 * baseline, on the same `taskClass`, and classify the result as improved,
 * worsened, neutral, confounded, or expired (architecture §3.4.3, §2.1 R2/R12).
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
}

/** The verdict of a percentage delta. */
export function verdictOf(deltaPct: number): OutcomeResult['verdict'] {
  if (deltaPct >= NEUTRAL_BAND_PCT) return 'improved'
  if (deltaPct <= -NEUTRAL_BAND_PCT) return 'worsened'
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

  const metric: MetricKey = outcome.result?.metric ?? pickMetric(outcome)
  const baseline = outcome.baselineWindow.metrics[metric]
  const treatment = currentWindow.metrics[metric]
  if (baseline === undefined || treatment === undefined) return { status: 'expired' }

  const delta = treatment - baseline
  const deltaPct = baseline === 0 ? 0 : (delta / baseline) * 100
  const posterior = posteriorFromDelta(prior.alpha, prior.beta, delta)
  const verdict = verdictOf(deltaPct)
  return {
    status: 'measured',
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

/** The metric a hypothesis targeted, recovered from the change type. */
function pickMetric(outcome: OutcomeRecord): MetricKey {
  switch (outcome.changeType) {
    case 'prompt-tweak':
    case 'preset-change':
    case 'config-change':
      return 'S1_TSR'
    case 'tool-description':
    case 'tool-strategy':
    case 'skill-distill':
      return 'S3_TUQ'
    case 'failure-avoidance':
      return 'S4_ERR'
    case 'fewshot-add':
      return 'S2_FPR'
    case 'preference':
    case 'project-context':
    case 'experience':
      return 'S6_EFN'
    default:
      return 'S1_TSR'
  }
}
