/**
 * Targets whose state lives in the `self_iterate` domain: the capability-layer
 * tables (few-shot / strategy / pitfall / skill), the memory-layer tables
 * (preference / project context / experience), and the two prompt-layer targets
 * whose effective value is the journal itself.
 *
 * The prompt and tool-description targets do not mutate the tool registry (a
 * duplicate registration in one scope throws, `Service tools.register`); their
 * effect is a `systemPrompt.section()` that renders the journal, so the change
 * is reversible by writing the previous value back.
 *
 * @module dsh-evolve/host/apply/targets/journal-backed
 */

import type { ChangeOp, Layer, TargetType } from '../../ledger/domain.ts'
import type { ChangeTarget, TargetEnv } from './types.ts'
import { latestJournalValue, targetEnv } from './types.ts'

/** Coerce an op value to a plain record. */
function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? { ...(value as Record<string, unknown>) } : {}
}

/** Read a string field, falling back to a default. */
function text(value: Record<string, unknown>, key: string, fallback: string): string {
  const found = value[key]
  return typeof found === 'string' && found.length > 0 ? found : fallback
}

/** The table surface a table-backed target needs. */
interface TableSurface {
  get(id: string): unknown
  put(id: string, value: unknown): Promise<void>
  delete(id: string): Promise<boolean>
}

/** A target backed by one domain table. */
function tableTarget(
  type: TargetType,
  layer: Layer,
  select: (env: TargetEnv) => TableSurface,
  normalise: (op: ChangeOp) => Record<string, unknown>,
): ChangeTarget {
  return {
    type,
    layer,
    reversible: true,
    read(op) {
      return select(targetEnv()).get(op.targetId)
    },
    async write(op) {
      const env = targetEnv()
      if (op.action === 'delete') {
        await select(env).delete(op.targetId)
        return
      }
      await select(env).put(op.targetId, { id: op.targetId, ...normalise(op) })
    },
  }
}

/** The prompt-layer target: its effective value is the latest journal entry. */
function journalTarget(type: TargetType, layer: Layer): ChangeTarget {
  return {
    type,
    layer,
    reversible: true,
    read(op) {
      return latestJournalValue(targetEnv().ledger, type, op.targetId)
    },
    // The journal entry the applier appends IS the write; the prompt section
    // renders it. Nothing else to do here.
    write() {},
  }
}

/** The capability-layer targets. */
export function capabilityTargets(): ChangeTarget[] {
  return [
    tableTarget('fewshot', 'capability',
      env => env.ledger.domain.table('fewshots'),
      op => {
        const value = record(op.value)
        return {
          taskClass: text(value, 'taskClass', op.targetId),
          trigger: text(value, 'trigger', op.targetId),
          example: text(value, 'example', ''),
          posteriorKey: text(value, 'posteriorKey', `${op.targetType}::${op.targetId}`),
          enabled: value.enabled !== false,
        }
      }),
    tableTarget('tool-strategy', 'capability',
      env => env.ledger.domain.table('strategies'),
      op => {
        const value = record(op.value)
        return {
          taskClass: text(value, 'taskClass', 'general'),
          toolName: text(value, 'toolName', op.targetId),
          whenToUse: text(value, 'whenToUse', ''),
          whenNotToUse: text(value, 'whenNotToUse', ''),
          posteriorKey: text(value, 'posteriorKey', `${op.targetType}::${op.targetId}`),
          enabled: value.enabled !== false,
        }
      }),
    tableTarget('pitfall', 'capability',
      env => env.ledger.domain.table('pitfalls'),
      op => {
        const value = record(op.value)
        return {
          pattern: text(value, 'pattern', op.targetId),
          avoidance: text(value, 'avoidance', ''),
          evidenceCount: typeof value.evidenceCount === 'number' ? value.evidenceCount : 1,
          posteriorKey: text(value, 'posteriorKey', `${op.targetType}::${op.targetId}`),
          enabled: value.enabled !== false,
        }
      }),
    // Skills are experience entries of kind `skill-distill`: one table, one
    // rollback story, and a domain-backed provider serves them to the catalog.
    tableTarget('skill', 'capability',
      env => env.ledger.domain.table('experiences'),
      op => {
        const value = record(op.value)
        const now = Date.now()
        return {
          layer: 'capability',
          kind: 'skill-distill',
          scope: {},
          trigger: text(value, 'description', op.targetId),
          content: text(value, 'body', text(value, 'description', '')),
          evidence: { outcomeIds: [], sessionIds: [] },
          posteriorKey: `${op.targetType}::${op.targetId}`,
          posteriorMean: 0.5,
          source: 'distilled',
          archived: false,
          createdAt: now,
          updatedAt: now,
        }
      }),
  ]
}

/** The memory-layer targets. */
export function memoryTargets(): ChangeTarget[] {
  return [
    tableTarget('preference', 'memory',
      env => env.ledger.domain.table('preferences'),
      op => {
        const value = record(op.value)
        return {
          scope: value.scope === 'project' || value.scope === 'session' ? value.scope : 'user',
          key: text(value, 'key', op.targetId),
          value: text(value, 'value', ''),
          source: value.source === 'explicit' ? 'explicit' : 'inferred',
          createdAt: Date.now(),
        }
      }),
    tableTarget('project-context', 'memory',
      env => env.ledger.domain.table('project_context'),
      op => {
        const value = record(op.value)
        return {
          projectRoot: text(value, 'projectRoot', op.targetId),
          key: text(value, 'key', 'context'),
          value: text(value, 'value', ''),
          source: value.source === 'explicit' ? 'explicit' : 'inferred',
          createdAt: Date.now(),
        }
      }),
    tableTarget('experience', 'memory',
      env => env.ledger.domain.table('experiences'),
      op => {
        const value = record(op.value)
        const now = Date.now()
        return {
          layer: 'memory',
          kind: 'experience',
          scope: {},
          trigger: text(value, 'trigger', op.targetId),
          content: text(value, 'content', ''),
          evidence: { outcomeIds: [], sessionIds: [] },
          posteriorKey: `${op.targetType}::${op.targetId}`,
          posteriorMean: 0.5,
          source: 'distilled',
          archived: false,
          createdAt: now,
          updatedAt: now,
        }
      }),
  ]
}

/** The prompt-layer targets. */
export function promptTargets(): ChangeTarget[] {
  return [journalTarget('prompt-section', 'config'), journalTarget('tool-description', 'config')]
}
