/**
 * Hypothesis generation: signals become testable hypotheses. Every hypothesis
 * carries an expected effect (which metric, which direction, how much) and a
 * falsifier, so the outcome stage can prove it wrong (architecture §1.3 [2]).
 *
 * @module dsh-evolve/host/proposal/generator
 */

import { nextId } from '../ledger/store.ts'
import { METRIC_LABELS } from '../metrics/definitions.ts'
import type { Signal } from '../signals/taxonomy.ts'
import type { Hypothesis } from '../signals/taxonomy.ts'

/** Prior confidence of a freshly generated hypothesis. */
export const PRIOR_CONFIDENCE = 0.5

/** The falsifier sentence for one hypothesis. */
function falsifierOf(signal: Signal): string {
  const direction = signal.direction === 'up' ? '提升' : '下降'
  return `若应用后 ${METRIC_LABELS[signal.metric]} 未${direction}，或下降超过 2%，则该假设不成立`
}

/** The expected minimum delta, derived from the signal's severity. */
function expectedDelta(signal: Signal): number {
  return Math.max(2, Math.round(signal.severity * 20))
}

/** The summary sentence for one hypothesis. */
function summaryOf(signal: Signal): string {
  const direction = signal.direction === 'up' ? '提升' : '降低'
  return `调整 ${signal.targetId} 以${direction} ${METRIC_LABELS[signal.metric]}`
}

/**
 * Turn signals into hypotheses, one per `(kind, targetId)`.
 * @param signals - the collected signals, most severe first.
 * @returns the hypotheses, most severe first.
 */
export function generateHypotheses(signals: readonly Signal[]): Hypothesis[] {
  const seen = new Set<string>()
  const hypotheses: Hypothesis[] = []
  for (const signal of signals) {
    const key = `${signal.kind}::${signal.targetId}`
    if (seen.has(key)) continue
    seen.add(key)
    hypotheses.push({
      id: nextId('hyp'),
      kind: signal.kind,
      layer: signal.layer,
      targetId: signal.targetId,
      targetType: signal.kind === 'prompt-tweak' ? 'prompt-section'
        : signal.kind === 'tool-description' ? 'tool-description'
        : signal.kind === 'preset-change' ? 'preset'
        : signal.kind === 'config-change' ? 'plugin-config'
        : signal.kind === 'skill-distill' ? 'skill'
        : signal.kind === 'fewshot-add' ? 'fewshot'
        : signal.kind === 'tool-strategy' ? 'tool-strategy'
        : signal.kind === 'failure-avoidance' ? 'pitfall'
        : signal.kind === 'preference' ? 'preference'
        : signal.kind === 'project-context' ? 'project-context'
        : 'experience',
      summary: summaryOf(signal),
      expected: { metric: signal.metric, direction: signal.direction, minDeltaPct: expectedDelta(signal) },
      falsifier: falsifierOf(signal),
      evidence: signal.evidence,
      confidence: PRIOR_CONFIDENCE,
    })
  }
  return hypotheses
}
