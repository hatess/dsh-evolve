/**
 * The seven smartness metrics and the Smartness Index (SI).
 *
 * Every metric folds from the session log only — no extra collection — as the
 * architecture requires (§1.2). SI is the weighted sum
 * `w1·S1 + w2·S2 + w3·S3 + w4·(1−S4) + w5·(1−S5) + w6·S6 + w7·(1−S7_norm)`.
 *
 * @module dsh-evolve/host/metrics/definitions
 */

import type { Counts, MetricKey } from '../ledger/domain.ts'
import type { SiWeights } from '../config.ts'

/** The metric keys, in SI order. */
export const METRIC_KEYS: readonly MetricKey[] = ['S1_TSR', 'S2_FPR', 'S3_TUQ', 'S4_ERR', 'S5_CD', 'S6_EFN', 'S7_CPO']

/** Human labels for the panel and the model-facing tool. */
export const METRIC_LABELS: Record<MetricKey, string> = {
  S1_TSR: '任务成功率',
  S2_FPR: '一次通过率',
  S3_TUQ: '工具使用质量',
  S4_ERR: '错误复发率',
  S5_CD: '用户纠正密度',
  S6_EFN: '显式反馈净正率',
  S7_CPO: '单位成果成本',
}

/** Whether a higher or a lower metric value is the good direction. */
export type MetricDirection = 'higher' | 'lower'

/**
 * Direction metadata per metric: the single source of truth for "which way is
 * better". Consumers must read this instead of hard-coding metric names.
 */
export const METRIC_DIRECTION: Record<MetricKey, MetricDirection> = {
  S1_TSR: 'higher',
  S2_FPR: 'higher',
  S3_TUQ: 'higher',
  S4_ERR: 'lower',
  S5_CD: 'lower',
  S6_EFN: 'higher',
  S7_CPO: 'lower',
}

/** Metrics where a lower value is better, derived from {@link METRIC_DIRECTION}. */
export const LOWER_IS_BETTER: ReadonlySet<MetricKey> = new Set<MetricKey>(
  (Object.keys(METRIC_DIRECTION) as MetricKey[]).filter(key => METRIC_DIRECTION[key] === 'lower'),
)

/**
 * The value at or beyond which a metric counts as healthy. Applied
 * symmetrically: a `higher` metric is healthy at `>= 0.6`, a `lower` metric at
 * `<= 0.4`.
 */
export const METRIC_GOOD_THRESHOLD = 0.6

/**
 * The sample count behind each metric, read from the window counts. A metric
 * with too few samples has no meaningful direction, so its card shows a neutral
 * dash instead of an arrow.
 * @param counts - the window's folded counts.
 * @returns the sample count per metric.
 */
export function metricSamples(counts: Counts): Record<MetricKey, number> {
  return {
    S1_TSR: counts.turns,
    S2_FPR: counts.turns,
    S3_TUQ: counts.toolCalls,
    S4_ERR: counts.toolCalls,
    S5_CD: counts.turns,
    S6_EFN: counts.feedbackPos + counts.feedbackNeg,
    S7_CPO: counts.completed,
  }
}

/**
 * Whether a metric value is in the good direction.
 * @param key - the metric key.
 * @param value - the metric value in `[0, 1]`.
 * @returns `true` when the value is healthy for that metric's direction.
 */
export function isMetricHealthy(key: MetricKey, value: number): boolean {
  return METRIC_DIRECTION[key] === 'lower'
    ? value <= 1 - METRIC_GOOD_THRESHOLD
    : value >= METRIC_GOOD_THRESHOLD
}

/** Tokens per completed turn treated as "as expensive as it gets" for S7. */
export const CPO_REFERENCE = 4000

/** The per-metric values of one window. */
export type MetricValues = Record<MetricKey, number>

/** An all-zero count block. */
export const EMPTY_COUNTS: Counts = {
  turns: 0,
  completed: 0,
  firstPass: 0,
  toolCalls: 0,
  toolErrors: 0,
  recurringErrors: 0,
  corrections: 0,
  feedbackPos: 0,
  feedbackNeg: 0,
  tokens: 0,
}

/** Clamp a ratio into `[0, 1]`. */
function ratio(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return 0
  return Math.min(1, Math.max(0, numerator / denominator))
}

/**
 * Fold one window's counts into the seven metric values.
 * @param counts - the window's folded counts.
 * @returns every metric in `[0, 1]` except S7, which is normalised too.
 */
export function computeMetrics(counts: Counts): MetricValues {
  const feedbackTotal = counts.feedbackPos + counts.feedbackNeg
  const cpo = counts.completed > 0 ? counts.tokens / counts.completed : 0
  return {
    S1_TSR: ratio(counts.completed, counts.turns),
    S2_FPR: ratio(counts.firstPass, counts.turns),
    S3_TUQ: ratio(counts.toolCalls - counts.toolErrors, counts.toolCalls),
    S4_ERR: ratio(counts.recurringErrors, counts.toolCalls),
    S5_CD: ratio(counts.corrections, counts.turns),
    S6_EFN: ratio(counts.feedbackPos, feedbackTotal),
    S7_CPO: Math.min(1, cpo / CPO_REFERENCE),
  }
}

/**
 * Weighted smartness index of one window.
 * @param metrics - the window's metric values.
 * @param weights - the SI weights.
 * @returns SI in `[0, 1]`.
 */
export function computeSi(metrics: MetricValues, weights: SiWeights): number {
  const si =
    weights.S1 * metrics.S1_TSR +
    weights.S2 * metrics.S2_FPR +
    weights.S3 * metrics.S3_TUQ +
    weights.S4 * (1 - metrics.S4_ERR) +
    weights.S5 * (1 - metrics.S5_CD) +
    weights.S6 * metrics.S6_EFN +
    weights.S7 * (1 - metrics.S7_CPO)
  return Math.min(1, Math.max(0, si))
}

/** Add two count blocks. */
export function addCounts(left: Counts, right: Counts): Counts {
  return {
    turns: left.turns + right.turns,
    completed: left.completed + right.completed,
    firstPass: left.firstPass + right.firstPass,
    toolCalls: left.toolCalls + right.toolCalls,
    toolErrors: left.toolErrors + right.toolErrors,
    recurringErrors: left.recurringErrors + right.recurringErrors,
    corrections: left.corrections + right.corrections,
    feedbackPos: left.feedbackPos + right.feedbackPos,
    feedbackNeg: left.feedbackNeg + right.feedbackNeg,
    tokens: left.tokens + right.tokens,
  }
}

/** The SI delta between two windows, in percentage points. */
export function siDelta(baseline: number, treatment: number): { delta: number; deltaPct: number } {
  const delta = treatment - baseline
  const deltaPct = baseline === 0 ? 0 : (delta / baseline) * 100
  return { delta, deltaPct }
}
