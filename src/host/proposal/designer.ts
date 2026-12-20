/**
 * The deterministic hypothesis → change-set mapping. The loop never invents a
 * write: each hypothesis kind maps to exactly one target type and one op shape
 * (architecture §1.3 stage [3], §3.2 "确定性映射，不自由发挥").
 *
 * @module dsh-evolve/host/proposal/designer
 */

import type { ChangeOp, HypothesisKind, TargetType } from '../ledger/domain.ts'
import type { Hypothesis } from '../signals/taxonomy.ts'
import { createChangeSet } from './changeset.ts'
import type { ChangeSet } from './changeset.ts'

/** The target type each hypothesis kind writes to. */
export const KIND_TARGET: Record<HypothesisKind, TargetType> = {
  'prompt-tweak': 'prompt-section',
  'tool-description': 'tool-description',
  'preset-change': 'preset',
  'config-change': 'plugin-config',
  'skill-distill': 'skill',
  'fewshot-add': 'fewshot',
  'tool-strategy': 'tool-strategy',
  'failure-avoidance': 'pitfall',
  'preference': 'preference',
  'project-context': 'project-context',
  'experience': 'experience',
}

/** Build the op value for one hypothesis. */
function opValue(hypothesis: Hypothesis): unknown {
  const evidence = hypothesis.evidence.join('；')
  switch (hypothesis.kind) {
    case 'prompt-tweak':
      return { text: `${hypothesis.summary}\n（依据：${evidence}）` }
    case 'tool-description':
      return { description: `${hypothesis.summary}（依据：${evidence}）` }
    case 'preset-change':
      return { insert: { summary: hypothesis.summary, evidence } }
    case 'config-change':
      return { patch: { [hypothesis.targetId]: hypothesis.summary } }
    case 'skill-distill':
      return { name: hypothesis.targetId, description: hypothesis.summary, body: `${hypothesis.summary}\n\n依据：${evidence}` }
    case 'fewshot-add':
      return { taskClass: hypothesis.targetId, trigger: hypothesis.summary, example: evidence }
    case 'tool-strategy':
      return { toolName: hypothesis.targetId, whenToUse: hypothesis.summary, whenNotToUse: hypothesis.falsifier }
    case 'failure-avoidance':
      return { pattern: hypothesis.targetId, avoidance: hypothesis.summary }
    case 'preference':
      return { scope: 'user', key: hypothesis.targetId, value: hypothesis.summary }
    case 'project-context':
      return { projectRoot: hypothesis.targetId, key: 'context', value: hypothesis.summary }
    case 'experience':
      return { trigger: hypothesis.summary, content: evidence }
    default:
      return { summary: hypothesis.summary }
  }
}

/**
 * Design the change set of one hypothesis.
 * @param hypothesis - the hypothesis to realise.
 * @param now - the creation timestamp.
 * @param candidateId - the candidate this change set answers, when any.
 * @returns the change set, or `undefined` when the hypothesis is unusable.
 */
export function designChangeSet(hypothesis: Hypothesis, now: number, candidateId?: string): ChangeSet | undefined {
  if (hypothesis.summary.trim().length === 0) return undefined
  const targetType = KIND_TARGET[hypothesis.kind]
  const op: ChangeOp = { targetType, targetId: hypothesis.targetId, action: 'set', value: opValue(hypothesis) }
  return createChangeSet(hypothesis, [op], now, candidateId)
}

/** Human-readable summary of a change set. */
export function describeChangeSet(changeSet: ChangeSet): string {
  return changeSet.ops.map(op => `${op.action} ${op.targetType}/${op.targetId}`).join(', ')
}
