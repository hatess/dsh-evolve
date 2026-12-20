/**
 * The deterministic hypothesis → change-set mapping. The loop never invents a
 * write: each hypothesis kind maps to exactly one target type and one op shape
 * (architecture §1.3 stage [3], §3.2 "确定性映射，不自由发挥").
 *
 * Two guards live here:
 *   - the op value must be an EXECUTABLE instruction, not a restatement of the
 *     hypothesis (see `instructions.ts`); an unactionable instruction rejects
 *     the candidate instead of reaching the review queue;
 *   - a `tool-strategy` target must name a real tool. `token-budget` is not a
 *     tool, so it maps to the `cost-discipline` prompt section instead of
 *     writing a strategy record nothing ever reads.
 *
 * @module dsh-evolve/host/proposal/designer
 */

import type { ChangeOp, HypothesisKind, Layer, TargetType } from '../ledger/domain.ts'
import type { Hypothesis } from '../signals/taxonomy.ts'
import { createChangeSet } from './changeset.ts'
import type { ChangeSet } from './changeset.ts'
import { instructionFor } from './instructions.ts'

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

/**
 * Targets that are not real tools. `token-budget` was emitted by the cost
 * signal as if it were a tool; it is a concept, so it maps to a prompt section.
 */
export const VIRTUAL_TOOL_TARGETS: ReadonlySet<string> = new Set(['token-budget'])

/** The prompt section a virtual tool target maps to. */
export const COST_DISCIPLINE_SECTION = 'cost-discipline'

/** What a design needs from the host. */
export interface DesignOptions {
  /**
   * The real tool names, when the host can list them. When omitted, only the
   * known-virtual targets are mapped; when supplied, any name outside the set
   * is mapped.
   */
  knownTools?: ReadonlySet<string>
}

/** The resolved target of a hypothesis. */
export interface ResolvedTarget {
  targetType: TargetType
  targetId: string
  layer: Layer
  /** Whether a virtual target was mapped to a real one. */
  mapped: boolean
}

/**
 * Resolve the concrete target of a hypothesis.
 * @param hypothesis - the hypothesis.
 * @param options - the host's known tool names, when available.
 * @returns the target to write, and whether it was remapped.
 */
export function resolveTarget(hypothesis: Hypothesis, options: DesignOptions = {}): ResolvedTarget {
  const declared = KIND_TARGET[hypothesis.kind]
  if (hypothesis.kind === 'tool-strategy') {
    const isReal = options.knownTools === undefined
      ? !VIRTUAL_TOOL_TARGETS.has(hypothesis.targetId)
      : options.knownTools.has(hypothesis.targetId)
    if (!isReal) {
      // A strategy record for a name that is not a tool is never read by
      // anything. The cost rule belongs in the prompt instead.
      return { targetType: 'prompt-section', targetId: COST_DISCIPLINE_SECTION, layer: 'config', mapped: true }
    }
  }
  return { targetType: declared, targetId: hypothesis.targetId, layer: hypothesis.layer, mapped: false }
}

/**
 * Build the op value for one hypothesis from its executable instruction.
 *
 * When a virtual target was remapped, the value must match the RESOLVED target
 * type, not the hypothesis kind: a `tool-strategy` mapped to
 * `prompt-section`/`cost-discipline` has to carry `{ text }`, because
 * `renderJournalRules` reads `text` for a prompt section. Generating
 * `{ toolName, whenToUse }` there would write a value nothing ever reads.
 */
function opValue(hypothesis: Hypothesis, target: ResolvedTarget, instruction: string): unknown {
  const evidence = hypothesis.evidence.join('；')
  if (target.mapped) {
    if (target.targetType === 'prompt-section') return { text: instruction }
    if (target.targetType === 'tool-description') return { description: instruction }
    // No other target type is reachable from a remap today; keep the shape
    // honest rather than silently writing a value the renderer cannot read.
    return { text: instruction, targetType: target.targetType }
  }
  switch (hypothesis.kind) {
    case 'prompt-tweak':
      return { text: instruction }
    case 'tool-description':
      return { description: instruction }
    case 'preset-change':
      return { insert: { summary: hypothesis.summary, instruction, evidence } }
    case 'config-change':
      return { patch: { [target.targetId]: instruction } }
    case 'skill-distill':
      return { name: target.targetId, description: hypothesis.summary, body: instruction }
    case 'fewshot-add':
      return { taskClass: target.targetId, trigger: hypothesis.summary, example: instruction }
    case 'tool-strategy':
      return { toolName: target.targetId, whenToUse: instruction, whenNotToUse: hypothesis.falsifier }
    case 'failure-avoidance':
      return { pattern: target.targetId, avoidance: instruction }
    case 'preference':
      return { scope: 'user', key: target.targetId, value: instruction }
    case 'project-context':
      return { projectRoot: target.targetId, key: 'context', value: instruction }
    case 'experience':
      return { trigger: hypothesis.summary, content: instruction }
    default:
      return { summary: hypothesis.summary, instruction }
  }
}

/**
 * Design the change set of one hypothesis.
 * @param hypothesis - the hypothesis to realise.
 * @param now - the creation timestamp.
 * @param candidateId - the candidate this change set answers, when any.
 * @param options - the host's known tool names, when available.
 * @returns the change set, or `undefined` when the hypothesis is unusable
 *   (empty summary, or an instruction that is only a restatement).
 */
export function designChangeSet(
  hypothesis: Hypothesis,
  now: number,
  candidateId?: string,
  options: DesignOptions = {},
): ChangeSet | undefined {
  if (hypothesis.summary.trim().length === 0) return undefined
  const target = resolveTarget(hypothesis, options)
  const instruction = instructionFor(hypothesis.kind, hypothesis.expected.metric, target.targetId)
  // A description of a change is not a change. Reject it rather than letting a
  // candidate reach the review queue with nothing actionable inside.
  if (instruction === undefined || !instruction.actionable) return undefined
  const op: ChangeOp = { targetType: target.targetType, targetId: target.targetId, action: 'set', value: opValue(hypothesis, target, instruction.text) }
  const effective: Hypothesis = target.mapped
    ? { ...hypothesis, layer: target.layer, targetId: target.targetId, targetType: target.targetType }
    : hypothesis
  return createChangeSet(effective, [op], now, candidateId)
}

/** Human-readable summary of a change set. */
export function describeChangeSet(changeSet: ChangeSet): string {
  return changeSet.ops.map(op => `${op.action} ${op.targetType}/${op.targetId}`).join(', ')
}
