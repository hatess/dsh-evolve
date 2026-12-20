/**
 * Model-facing tools. Both are read-only or propose-only: there is deliberately
 * NO apply tool, so the model can never apply a change itself
 * (architecture §3.4.8, §5.3 invariant 1).
 *
 * @module dsh-evolve/host/surface/tools
 */

import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { Runtime } from '../runtime.ts'
import { confidenceMatrix, loopStatus, smartness } from '../insight/index.ts'
import { nextId } from '../ledger/store.ts'
import { designChangeSet } from '../proposal/designer.ts'
import { HYPOTHESIS_KINDS } from '../ledger/domain.ts'
import type { Hypothesis } from '../signals/taxonomy.ts'

/** Render a JSON value as one text block. */
function renderValue(_args: unknown, value: unknown): ContentBlock[] {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

/** The read-only insights tool. */
const INSIGHTS_SCHEMA = {
  view: {
    type: 'string',
    required: true,
    enum: ['metrics', 'candidates', 'confidence', 'experiences', 'loop'],
    description: 'Which read model to return.',
  },
  sessionId: { type: 'string', description: 'Limit the view to one Session.' },
} as const

/** The propose-only tool. */
const PROPOSE_SCHEMA = {
  kind: { type: 'string', required: true, enum: [...HYPOTHESIS_KINDS], description: 'The hypothesis kind.' },
  targetId: { type: 'string', required: true, description: 'The concrete target the change would touch.' },
  summary: { type: 'string', required: true, description: 'One sentence describing the change.' },
  expected: {
    type: 'object',
    required: true,
    additionalProperties: false,
    description: 'The testable expected effect.',
    properties: {
      metric: { type: 'string', required: true, description: 'The metric key, such as S1_TSR.' },
      direction: { type: 'string', required: true, enum: ['up', 'down'], description: 'The expected direction.' },
      minDeltaPct: { type: 'number', required: true, description: 'The minimum expected percentage change.' },
    },
  },
  falsifier: { type: 'string', required: true, description: 'What would prove the hypothesis wrong.' },
  evidence: { type: 'array', required: true, items: { type: 'string' }, description: 'The observed evidence lines.' },
} as const

/** The layer a hypothesis kind writes to. */
function layerOf(kind: Hypothesis['kind']): Hypothesis['layer'] {
  if (kind === 'preference' || kind === 'project-context' || kind === 'experience') return 'memory'
  if (kind === 'prompt-tweak' || kind === 'tool-description' || kind === 'preset-change' || kind === 'config-change') return 'config'
  return 'capability'
}

/** The target type a hypothesis kind writes to. */
function targetOf(kind: Hypothesis['kind']): Hypothesis['targetType'] {
  switch (kind) {
    case 'prompt-tweak': return 'prompt-section'
    case 'tool-description': return 'tool-description'
    case 'preset-change': return 'preset'
    case 'config-change': return 'plugin-config'
    case 'skill-distill': return 'skill'
    case 'fewshot-add': return 'fewshot'
    case 'tool-strategy': return 'tool-strategy'
    case 'failure-avoidance': return 'pitfall'
    case 'preference': return 'preference'
    case 'project-context': return 'project-context'
    default: return 'experience'
  }
}

/** Register the two model-facing tools. */
export function registerTools(runtime: Runtime): void {
  const ctx = runtime.ctx
  // `tools` is an optional service: join it through `ctx.inject` so the plugin
  // still mounts in a profile without a tool registry.
  ctx.effect(() => ctx.inject(['tools'], host => {
    host.effect(() => host.tools.register(defineTool({
    name: 'self_iterate_insights',
    description: 'Read the Evolve smartness metrics, pending candidates, confidence matrix, experience library, or learning-loop status. Read-only: it never applies a change.',
    parameters: INSIGHTS_SCHEMA,
    output: { schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, data: { type: 'object', additionalProperties: true } } }, render: renderValue },
    isConcurrencySafe: () => true,
    execute(args) {
      const input = args as { view: string; sessionId?: string }
      switch (input.view) {
        case 'metrics':
          return { ok: true, data: smartness(runtime, input.sessionId) }
        case 'candidates':
          return { ok: true, data: { items: runtime.ledger.listCandidates() } }
        case 'confidence':
          return { ok: true, data: { items: confidenceMatrix(runtime) } }
        case 'experiences':
          return { ok: true, data: { items: runtime.ledger.listExperiences() } }
        case 'loop':
          return { ok: true, data: loopStatus(runtime) }
        default:
          return { ok: false, data: { error: `unknown view: ${input.view}` } }
      }
    },
  })), 'Evolve: insights tool')

    host.effect(() => host.tools.register(defineTool({
    name: 'self_iterate_propose',
    description: 'Propose a testable Evolve hypothesis from signals already observed in this session. It creates a candidate awaiting user review; it never applies the change.',
    parameters: PROPOSE_SCHEMA,
    output: { schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true }, candidateId: { type: 'string' }, error: { type: 'string' } } }, render: renderValue },
    async execute(args) {
      const input = args as {
        kind: Hypothesis['kind']
        targetId: string
        summary: string
        expected: { metric: string; direction: 'up' | 'down'; minDeltaPct: number }
        falsifier: string
        evidence: string[]
      }
      const hypothesis: Hypothesis = {
        id: nextId('hyp'),
        kind: input.kind,
        layer: layerOf(input.kind),
        targetId: input.targetId,
        targetType: targetOf(input.kind),
        summary: input.summary,
        expected: { metric: input.expected.metric as Hypothesis['expected']['metric'], direction: input.expected.direction, minDeltaPct: input.expected.minDeltaPct },
        falsifier: input.falsifier,
        evidence: input.evidence,
        confidence: 0.5,
      }
      const changeSet = designChangeSet(hypothesis, runtime.now(), undefined, { knownTools: runtime.knownTools() })
      if (changeSet === undefined) return { ok: false, candidateId: '', error: 'the generated instruction is not actionable' }
      const candidate = {
        id: nextId('cand'),
        hypothesisId: hypothesis.id,
        kind: hypothesis.kind,
        layer: hypothesis.layer,
        targetId: hypothesis.targetId,
        targetType: hypothesis.targetType,
        summary: hypothesis.summary,
        expected: hypothesis.expected,
        falsifier: hypothesis.falsifier,
        evidence: hypothesis.evidence,
        status: 'awaiting_review' as const,
        changeId: changeSet.id,
        createdAt: runtime.now(),
        updatedAt: runtime.now(),
      }
      await runtime.ledger.putChange({ ...changeSet, candidateId: candidate.id, status: 'awaiting_review' })
      await runtime.ledger.putCandidate(candidate)
      return { ok: true, candidateId: candidate.id, error: '' }
    },
  })), 'Evolve: propose tool')
  }), 'Evolve: tools')
}
