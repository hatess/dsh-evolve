/**
 * The read model the panel and the model-facing tool consume: the smartness
 * curve, the metric dashboard, the learning-loop status, and the confidence
 * matrix. Pure reads over the ledger and the projection; nothing is written.
 *
 * @module dsh-evolve/host/insight
 */

import type { MetricKey, PosteriorRecord } from '../ledger/domain.ts'
import type { Runtime } from '../runtime.ts'
import { aggregateSi, curve, groupByTaskClass } from '../metrics/aggregator.ts'
import type { MetricWindow, SiPoint } from '../metrics/aggregator.ts'
import { computeMetrics, computeSi, isMetricHealthy, METRIC_KEYS, METRIC_LABELS, METRIC_DIRECTION, metricSamples } from '../metrics/definitions.ts'
import type { MetricDirection } from '../metrics/definitions.ts'

/** The arrow a metric card shows. */
export type MetricTrend = 'up' | 'down' | 'none'
import type { MetricValues } from '../metrics/definitions.ts'
import { autoStateLabel } from '../confidence/gating.ts'

/** The smartness view of one session or of the whole comparable set. */
export interface SmartnessView {
  curve: SiPoint[]
  metrics: MetricValues
  /** The folded counts the metrics came from. */
  counts: Counts
  /** The sample count behind each metric. */
  samples: Record<MetricKey, number>
  /** Whether a higher or a lower value is the good direction, per metric. */
  directions: Record<MetricKey, MetricDirection>
  /**
   * The arrow each metric card shows: `up` when the value is in the good
   * direction, `down` when it is not, and `none` when the sample count is below
   * the policy's `minSamples` (a dash, not a trend).
   */
  trends: Record<MetricKey, MetricTrend>
  si: number
  windows: number
  taskClass: string
  labels: Record<MetricKey, string>
}

/** One row of the confidence matrix. */
export interface ConfidenceCell {
  key: string
  changeType: string
  targetId: string
  layer: string
  mean: number
  ci95: [number, number]
  n: number
  trend: string
  autoEligible: boolean
  state: string
}

/** The learning-loop status. */
export interface LoopStatus {
  candidates: Record<string, number>
  outcomes: Record<string, number>
  posteriors: number
  experiences: number
  pendingReview: number
  observing: number
  pendingDistillation: number
  journal: number
  mode: string
  budgetUsed: number
  budgetMax: number
  /** Minimum observations before a metric's direction is meaningful. */
  minSamples: number
}

/** The smartness view of one session, or of every live session. */
export function smartness(runtime: Runtime, sessionId?: string): SmartnessView {
  const window = sessionId === undefined ? undefined : runtime.windowOf(sessionId)
  const windows: MetricWindow[] = window === undefined ? runtime.windows() : [window]
  const groups = groupByTaskClass(windows)
  const taskClass = window?.taskClass ?? (groups.size === 1 ? [...groups.keys()][0] : 'general')
  const comparable = groups.get(taskClass) ?? windows
  const counts = comparable.reduce(
    (total, item) => ({
      turns: total.turns + item.counts.turns,
      completed: total.completed + item.counts.completed,
      firstPass: total.firstPass + item.counts.firstPass,
      toolCalls: total.toolCalls + item.counts.toolCalls,
      toolErrors: total.toolErrors + item.counts.toolErrors,
      recurringErrors: total.recurringErrors + item.counts.recurringErrors,
      corrections: total.corrections + item.counts.corrections,
      feedbackPos: total.feedbackPos + item.counts.feedbackPos,
      feedbackNeg: total.feedbackNeg + item.counts.feedbackNeg,
      tokens: total.tokens + item.counts.tokens,
    }),
    { turns: 0, completed: 0, firstPass: 0, toolCalls: 0, toolErrors: 0, recurringErrors: 0, corrections: 0, feedbackPos: 0, feedbackNeg: 0, tokens: 0 },
  )
  const metrics = computeMetrics(counts)
  const samples = metricSamples(counts)
  // A metric with fewer than `minSamples` observations has no meaningful
  // direction: its card shows a neutral dash instead of an arrow.
  const minSamples = Math.max(1, runtime.config.minSamples)
  const trends = {} as Record<MetricKey, MetricTrend>
  for (const key of METRIC_KEYS) {
    trends[key] = samples[key] < minSamples ? 'none' : isMetricHealthy(key, metrics[key]) ? 'up' : 'down'
  }
  return {
    curve: curve(windows),
    metrics,
    counts,
    samples,
    directions: METRIC_DIRECTION,
    trends,
    si: computeSi(metrics, runtime.config.siWeights),
    windows: windows.length,
    taskClass,
    labels: METRIC_LABELS,
  }
}

/** The learning-loop status. */
export function loopStatus(runtime: Runtime): LoopStatus {
  const candidates: Record<string, number> = {}
  for (const candidate of runtime.ledger.listCandidates()) {
    candidates[candidate.status] = (candidates[candidate.status] ?? 0) + 1
  }
  const outcomes: Record<string, number> = {}
  for (const outcome of runtime.ledger.listOutcomes()) {
    outcomes[outcome.status] = (outcomes[outcome.status] ?? 0) + 1
  }
  const policy = runtime.ledger.readPolicy()
  return {
    candidates,
    outcomes,
    posteriors: runtime.ledger.listPosteriors().length,
    experiences: runtime.ledger.listExperiences().filter(entry => !entry.archived).length,
    pendingReview: candidates.awaiting_review ?? 0,
    observing: outcomes.registered ?? 0,
    pendingDistillation: runtime.ledger.listOutcomes().filter(outcome => outcome.status === 'measured' && outcome.result?.verdict === 'improved').length,
    journal: runtime.ledger.listJournal().length,
    mode: policy.mode,
    budgetUsed: runtime.ledger.appliedInWindow(runtime.now(), policy.windowMs),
    budgetMax: policy.maxChangesPerWindow,
    minSamples: policy.minSamples,
  }
}

/** The confidence matrix. */
export function confidenceMatrix(runtime: Runtime): ConfidenceCell[] {
  return runtime.ledger.listPosteriors()
    .map((record: PosteriorRecord) => ({
      key: record.key,
      changeType: record.changeType,
      targetId: record.targetId,
      layer: record.layer,
      mean: record.mean,
      ci95: record.ci95,
      n: record.n,
      trend: record.trend,
      autoEligible: record.autoEligible,
      state: autoStateLabel(record),
    }))
    .sort((left, right) => right.mean - left.mean)
}

/** The whole comparable-set SI, used by the panel header. */
export function aggregateSmartness(runtime: Runtime): number {
  return aggregateSi(runtime.windows(), runtime.config.siWeights)
}
