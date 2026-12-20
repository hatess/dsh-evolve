/**
 * Signal and hypothesis vocabulary: what the loop can observe and what it may
 * propose. Zod schemas here are the validation boundary for both.
 *
 * @module dsh-evolve/host/signals/taxonomy
 */

import { z } from 'zod'
import { HYPOTHESIS_KINDS, LAYERS, METRIC_KEYS, SIGNAL_TIERS, TARGET_TYPES } from '../ledger/domain.ts'
import type { HypothesisKind, Layer, MetricKey, SignalTier, TargetType } from '../ledger/domain.ts'

/** A collected signal. */
export interface Signal {
  id: string
  sessionId: string
  tier: SignalTier
  kind: HypothesisKind
  layer: Layer
  targetId: string
  metric: MetricKey
  direction: 'up' | 'down'
  severity: number
  evidence: string[]
  windowStart: number
  windowEnd: number
  createdAt: number
}

/** A testable hypothesis: an expected effect plus a falsifier. */
export interface Hypothesis {
  id: string
  kind: HypothesisKind
  layer: Layer
  targetId: string
  targetType: TargetType
  summary: string
  expected: { metric: MetricKey; direction: 'up' | 'down'; minDeltaPct: number }
  falsifier: string
  evidence: string[]
  confidence: number
}

/** The zod schema of a signal. */
export const signalRecordSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  tier: z.enum(SIGNAL_TIERS),
  kind: z.enum(HYPOTHESIS_KINDS),
  layer: z.enum(LAYERS),
  targetId: z.string().min(1),
  metric: z.enum(METRIC_KEYS),
  direction: z.enum(['up', 'down']),
  severity: z.number().min(0),
  evidence: z.array(z.string()),
  windowStart: z.number().int().nonnegative(),
  windowEnd: z.number().int().nonnegative(),
  createdAt: z.number().int().nonnegative(),
})

/** The zod schema of a hypothesis. */
export const hypothesisSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(HYPOTHESIS_KINDS),
  layer: z.enum(LAYERS),
  targetId: z.string().min(1),
  targetType: z.enum(TARGET_TYPES),
  summary: z.string(),
  expected: z.object({ metric: z.enum(METRIC_KEYS), direction: z.enum(['up', 'down']), minDeltaPct: z.number() }),
  falsifier: z.string(),
  evidence: z.array(z.string()),
  confidence: z.number().min(0).max(1),
})

/** Which hypothesis kind a target type implies. */
export const TARGET_KIND: Record<TargetType, HypothesisKind> = {
  'prompt-section': 'prompt-tweak',
  'tool-description': 'tool-description',
  'preset': 'preset-change',
  'plugin-config': 'config-change',
  'settings': 'config-change',
  'skill': 'skill-distill',
  'fewshot': 'fewshot-add',
  'tool-strategy': 'tool-strategy',
  'pitfall': 'failure-avoidance',
  'preference': 'preference',
  'project-context': 'project-context',
  'experience': 'experience',
}

/** Human summary of one hypothesis. */
export function describeHypothesis(hypothesis: Hypothesis): string {
  const direction = hypothesis.expected.direction === 'up' ? '提升' : '降低'
  return `${hypothesis.summary}（预期${direction} ${hypothesis.expected.metric} ≥ ${hypothesis.expected.minDeltaPct}%；反例：${hypothesis.falsifier}）`
}
