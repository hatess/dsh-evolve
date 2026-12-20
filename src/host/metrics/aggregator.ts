/**
 * Window aggregation: one projection view per session becomes one comparable
 * `MetricWindow`; windows of the same `taskClass` are the only comparable set
 * (architecture §1.2, §2.1 R11).
 *
 * @module dsh-evolve/host/metrics/aggregator
 */

import { computeMetrics, computeSi } from './definitions.ts'
import type { SelfIterateMetricsView } from './projection.ts'
import type { Counts, MetricKey } from '../ledger/domain.ts'
import type { SiWeights } from '../config.ts'

/** One aggregated metric window. */
export interface MetricWindow {
  sessionId: string
  taskClass: string
  counts: Counts
  metrics: Record<MetricKey, number>
  si: number
}

/** One point of the smartness curve. */
export interface SiPoint {
  sessionId: string
  taskClass: string
  si: number
  turns: number
}

/** Aggregate one session's projection view into a window. */
export function aggregateWindow(sessionId: string, view: SelfIterateMetricsView | undefined): MetricWindow | null {
  if (view === undefined) return null
  const metrics = computeMetrics(view.counts)
  return { sessionId, taskClass: view.taskClass, counts: view.counts, metrics, si: computeSi(metrics, DEFAULT_WEIGHTS) }
}

/** Aggregate every session view into windows. */
export function aggregateAll(views: ReadonlyArray<readonly [string, SelfIterateMetricsView | undefined]>): MetricWindow[] {
  const windows: MetricWindow[] = []
  for (const [sessionId, view] of views) {
    const window = aggregateWindow(sessionId, view)
    if (window !== null) windows.push(window)
  }
  return windows
}

/** Group windows by task class; only same-class windows are comparable. */
export function groupByTaskClass(windows: readonly MetricWindow[]): Map<string, MetricWindow[]> {
  const groups = new Map<string, MetricWindow[]>()
  for (const window of windows) {
    const group = groups.get(window.taskClass)
    if (group === undefined) groups.set(window.taskClass, [window])
    else group.push(window)
  }
  return groups
}

/** Sum the counts of several windows. */
export function sumCounts(windows: readonly MetricWindow[]): Counts {
  return windows.reduce<Counts>(
    (total, window) => ({
      turns: total.turns + window.counts.turns,
      completed: total.completed + window.counts.completed,
      firstPass: total.firstPass + window.counts.firstPass,
      toolCalls: total.toolCalls + window.counts.toolCalls,
      toolErrors: total.toolErrors + window.counts.toolErrors,
      recurringErrors: total.recurringErrors + window.counts.recurringErrors,
      corrections: total.corrections + window.counts.corrections,
      feedbackPos: total.feedbackPos + window.counts.feedbackPos,
      feedbackNeg: total.feedbackNeg + window.counts.feedbackNeg,
      tokens: total.tokens + window.counts.tokens,
    }),
    { turns: 0, completed: 0, firstPass: 0, toolCalls: 0, toolErrors: 0, recurringErrors: 0, corrections: 0, feedbackPos: 0, feedbackNeg: 0, tokens: 0 },
  )
}

/** The smartness curve: one point per window, ordered by turn count. */
export function curve(windows: readonly MetricWindow[]): SiPoint[] {
  return [...windows]
    .sort((left, right) => left.counts.turns - right.counts.turns)
    .map(window => ({ sessionId: window.sessionId, taskClass: window.taskClass, si: window.si, turns: window.counts.turns }))
}

/** The SI of the whole comparable set, using the configured weights. */
export function aggregateSi(windows: readonly MetricWindow[], weights: SiWeights): number {
  if (windows.length === 0) return 0
  const counts = sumCounts(windows)
  return computeSi(computeMetrics(counts), weights)
}

/** Weights used by the projection view; the panel recomputes with the policy's. */
const DEFAULT_WEIGHTS: SiWeights = { S1: 0.3, S2: 0.2, S3: 0.15, S4: 0.15, S5: 0.1, S6: 0.1, S7: 0.1 }
