/**
 * Change sets: the deterministic, hashable unit the applier executes.
 *
 * A change set is never free-form: the designer maps a hypothesis to ops, and
 * `validateChangeSet` rejects anything the target layer cannot write
 * (architecture §3.2 "确定性映射，不自由发挥").
 *
 * @module dsh-evolve/host/proposal/changeset
 */

import { createHash } from 'node:crypto'
import { z } from 'zod'
import { TARGET_LAYER, TARGET_TYPES } from '../ledger/domain.ts'
import type { ChangeOp, ChangeRecord, HypothesisKind, Layer, MetricKey, TargetType } from '../ledger/domain.ts'
import type { Hypothesis } from '../signals/taxonomy.ts'

/** A designed change set. */
export interface ChangeSet {
  id: string
  hypothesisId: string
  candidateId?: string
  layer: Layer
  changeType: HypothesisKind
  targetId: string
  ops: ChangeOp[]
  /**
   * The effect the hypothesis predicted. Carried through to the outcome
   * observation so measurement uses the metric the hypothesis named instead of
   * guessing one from the change type.
   */
  expected: { metric: MetricKey; direction: 'up' | 'down'; minDeltaPct: number }
  changeSetHash: string
  status: ChangeRecord['status']
  createdAt: number
  appliedAt?: number
}

/** The op schema, re-exported for callers that validate externally. */
export const changeOpSchema = z.object({
  targetType: z.enum(TARGET_TYPES),
  targetId: z.string().min(1),
  action: z.enum(['set', 'delete']),
  value: z.unknown().optional(),
})

/** Stable JSON: object keys sorted so the hash does not depend on insertion order. */
function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`
}

/**
 * Hash a change set's identity: its type, target, and ops.
 * @param input - the change set fields that identify it.
 * @returns a hex sha256 prefix.
 */
export function changeSetHash(input: { changeType: string; targetId: string; ops: readonly ChangeOp[] }): string {
  return createHash('sha256').update(stableJson({ changeType: input.changeType, targetId: input.targetId, ops: input.ops })).digest('hex').slice(0, 16)
}

/**
 * Validate a change set before it reaches the applier.
 * @param changeSet - the candidate change set.
 * @returns a list of problems; empty means valid.
 */
export function validateChangeSet(changeSet: ChangeSet): string[] {
  const problems: string[] = []
  if (changeSet.ops.length === 0) problems.push('change set has no ops')
  if (changeSet.targetId.trim().length === 0) problems.push('change set has an empty targetId')
  for (const op of changeSet.ops) {
    if (!TARGET_TYPES.includes(op.targetType)) {
      problems.push(`unknown target type: ${op.targetType}`)
      continue
    }
    const layer = TARGET_LAYER[op.targetType]
    if (layer !== changeSet.layer) {
      problems.push(`op target ${op.targetType} belongs to layer ${layer}, change set is ${changeSet.layer}`)
    }
    if (op.action === 'set' && op.value === undefined) problems.push(`set op on ${op.targetType} has no value`)
    if (op.targetId.trim().length === 0) problems.push('op has an empty targetId')
  }
  const expected = changeSetHash(changeSet)
  if (changeSet.changeSetHash !== expected) {
    problems.push(`changeSetHash mismatch: expected ${expected}, got ${changeSet.changeSetHash}`)
  }
  return problems
}

/**
 * Build a change set from a hypothesis and its ops.
 * @param hypothesis - the hypothesis being realised.
 * @param ops - the ops the designer produced.
 * @param now - the creation timestamp.
 * @param candidateId - the candidate this change set answers, when any.
 * @returns the change set.
 */
export function createChangeSet(hypothesis: Hypothesis, ops: ChangeOp[], now: number, candidateId?: string): ChangeSet {
  const identity = { changeType: hypothesis.kind, targetId: hypothesis.targetId, ops }
  return {
    id: `chg_${createHash('sha256').update(`${hypothesis.id}:${now}`).digest('hex').slice(0, 12)}`,
    hypothesisId: hypothesis.id,
    ...candidateId === undefined ? {} : { candidateId },
    layer: hypothesis.layer,
    changeType: hypothesis.kind,
    targetId: hypothesis.targetId,
    ops,
    expected: hypothesis.expected,
    changeSetHash: changeSetHash(identity),
    status: 'designed',
    createdAt: now,
  }
}
