/**
 * Signal collection: T1 explicit feedback is a first-class signal, T2 outcome
 * signals drive hypotheses, T3 proxy signals only order the queue and never
 * enter a posterior update (architecture §1.2, §5.3 invariant 10).
 *
 * @module dsh-evolve/host/signals/collector
 */

import { nextId } from '../ledger/store.ts'
import { METRIC_LABELS } from '../metrics/definitions.ts'
import type { MetricWindow } from '../metrics/aggregator.ts'
import type { SelfIterateMetricsState } from '../metrics/projection.ts'
import type { HypothesisKind, Layer, MetricKey, SignalTier, TargetType } from '../ledger/domain.ts'
import type { Signal } from './taxonomy.ts'

/** A signal rule: when it fires and what it proposes. */
interface SignalRule {
  tier: SignalTier
  kind: HypothesisKind
  layer: Layer
  targetType: TargetType
  metric: MetricKey
  direction: 'up' | 'down'
  /** Minimum sample size before the rule may fire. */
  minSamples: (state: SelfIterateMetricsState) => number
  /** Fires when the predicate holds. */
  fires: (state: SelfIterateMetricsState, window: MetricWindow) => boolean
  /** The concrete target the change would touch. */
  target: (state: SelfIterateMetricsState, window: MetricWindow) => string
  /** Human evidence lines. */
  evidence: (state: SelfIterateMetricsState, window: MetricWindow) => string[]
  /** 0..1 severity used to order the queue. */
  severity: (state: SelfIterateMetricsState, window: MetricWindow) => number
}

/** The top recurring `(tool × error.code)` key of a session. */
function topRecurringError(state: SelfIterateMetricsState): { key: string; count: number } | null {
  let best: { key: string; count: number } | null = null
  for (const [key, count] of Object.entries(state.errorSeen)) {
    if (count < 2) continue
    if (best === null || count > best.count) best = { key, count }
  }
  return best
}

/** The tool with the most errors. */
function worstTool(state: SelfIterateMetricsState): string {
  const counts = new Map<string, number>()
  for (const [key, count] of Object.entries(state.errorSeen)) {
    const tool = key.split('::')[0] ?? 'unknown'
    counts.set(tool, (counts.get(tool) ?? 0) + count)
  }
  let best = 'unknown'
  let bestCount = 0
  for (const [tool, count] of counts) {
    if (count > bestCount) {
      best = tool
      bestCount = count
    }
  }
  return best
}

/** The rule table. */
const RULES: readonly SignalRule[] = [
  {
    tier: 'T1',
    kind: 'preference',
    layer: 'memory',
    targetType: 'preference',
    metric: 'S6_EFN',
    direction: 'up',
    minSamples: state => state.feedbackNeg,
    fires: state => state.feedbackNeg > 0,
    target: () => 'user-feedback',
    evidence: state => [`feedback/message-put negative ×${state.feedbackNeg}`],
    severity: state => state.feedbackNeg / Math.max(1, state.feedbackPos + state.feedbackNeg),
  },
  {
    tier: 'T1',
    kind: 'experience',
    layer: 'memory',
    targetType: 'experience',
    metric: 'S6_EFN',
    direction: 'up',
    minSamples: state => state.feedbackPos,
    fires: state => state.feedbackPos > 0,
    target: () => 'positive-feedback',
    evidence: state => [`feedback/message-put positive ×${state.feedbackPos}`],
    severity: state => state.feedbackPos / Math.max(1, state.feedbackPos + state.feedbackNeg),
  },
  {
    tier: 'T2',
    kind: 'prompt-tweak',
    layer: 'config',
    targetType: 'prompt-section',
    metric: 'S1_TSR',
    direction: 'up',
    minSamples: state => state.turns,
    fires: (_state, window) => window.counts.turns >= 3 && window.metrics.S1_TSR < 0.6,
    target: () => 'system-prompt',
    evidence: (_state, window) => [`turn/end completed ${window.counts.completed}/${window.counts.turns}`],
    severity: (_state, window) => 0.6 - window.metrics.S1_TSR,
  },
  {
    tier: 'T2',
    kind: 'tool-strategy',
    layer: 'capability',
    targetType: 'tool-strategy',
    metric: 'S3_TUQ',
    direction: 'up',
    minSamples: state => state.toolCalls,
    fires: (_state, window) => window.counts.toolCalls >= 5 && window.metrics.S3_TUQ < 0.8,
    target: state => worstTool(state),
    evidence: (_state, window) => [`tool/result error ${window.counts.toolErrors}/${window.counts.toolCalls}`],
    severity: (_state, window) => 0.8 - window.metrics.S3_TUQ,
  },
  {
    tier: 'T2',
    kind: 'failure-avoidance',
    layer: 'capability',
    targetType: 'pitfall',
    metric: 'S4_ERR',
    direction: 'down',
    minSamples: state => state.recurringErrors,
    fires: (_state, window) => window.counts.recurringErrors >= 2 && window.metrics.S4_ERR > 0.2,
    target: state => topRecurringError(state)?.key ?? 'unknown::unknown',
    evidence: state => {
      const top = topRecurringError(state)
      return top === null ? [] : [`tool/result error ${top.key} ×${top.count}`]
    },
    severity: (_state, window) => window.metrics.S4_ERR,
  },
  {
    tier: 'T2',
    kind: 'prompt-tweak',
    layer: 'config',
    targetType: 'prompt-section',
    metric: 'S5_CD',
    direction: 'down',
    minSamples: state => state.corrections,
    fires: (_state, window) => window.counts.corrections >= 2 && window.metrics.S5_CD > 0.25,
    target: () => 'system-prompt',
    evidence: (_state, window) => [`user/message correction ×${window.counts.corrections}`],
    severity: (_state, window) => window.metrics.S5_CD,
  },
  {
    tier: 'T2',
    kind: 'tool-strategy',
    layer: 'capability',
    targetType: 'tool-strategy',
    metric: 'S7_CPO',
    direction: 'down',
    minSamples: state => state.completed,
    fires: (_state, window) => window.counts.completed >= 3 && window.metrics.S7_CPO > 0.7,
    target: () => 'token-budget',
    evidence: (_state, window) => [`assistant/message usage ${window.counts.tokens} tokens / ${window.counts.completed} turns`],
    severity: (_state, window) => window.metrics.S7_CPO,
  },
  {
    // T3: a proxy signal. It orders the queue only and never updates a posterior.
    tier: 'T3',
    kind: 'fewshot-add',
    layer: 'capability',
    targetType: 'fewshot',
    metric: 'S2_FPR',
    direction: 'up',
    minSamples: state => state.turns,
    fires: (_state, window) => window.counts.turns >= 4 && window.metrics.S2_FPR < 0.5,
    target: (_state, window) => window.taskClass,
    evidence: (_state, window) => [`turn/end first-pass ${window.counts.firstPass}/${window.counts.turns}`],
    severity: (_state, window) => 0.5 - window.metrics.S2_FPR,
  },
]

/**
 * Collect every signal a window currently supports.
 * @param sessionId - the session the window belongs to.
 * @param state - the session's projection state.
 * @param window - the aggregated window.
 * @param now - the collection timestamp.
 * @returns the fired signals, most severe first.
 */
export function collectSignals(sessionId: string, state: SelfIterateMetricsState, window: MetricWindow, now: number): Signal[] {
  const signals: Signal[] = []
  for (const rule of RULES) {
    if (rule.minSamples(state) <= 0) continue
    if (!rule.fires(state, window)) continue
    signals.push({
      id: nextId('sig'),
      sessionId,
      tier: rule.tier,
      kind: rule.kind,
      layer: rule.layer,
      targetId: rule.target(state, window),
      metric: rule.metric,
      direction: rule.direction,
      severity: rule.severity(state, window),
      evidence: rule.evidence(state, window),
      windowStart: window.counts.turns,
      windowEnd: window.counts.turns,
      createdAt: now,
    })
  }
  return signals.sort((left, right) => right.severity - left.severity)
}

/** Human label of a signal, used in the panel and the model-facing tool. */
export function describeSignal(signal: Signal): string {
  const tier = signal.tier === 'T1' ? '显式反馈' : signal.tier === 'T2' ? '结果信号' : '代理信号'
  return `[${tier}] ${signal.targetId} · ${METRIC_LABELS[signal.metric]} ${signal.direction === 'up' ? '↑' : '↓'} · ${signal.evidence.join('；')}`
}
