/**
 * Rollback: write a journal entry's `before` back through the same target
 * adapter, append a compensating journal entry, and mark the original as
 * rolled back (architecture §5.1).
 *
 * @module dsh-evolve/host/apply/rollback
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Config } from '../config.ts'
import type { Ledger } from '../ledger/store.ts'
import { nextId } from '../ledger/store.ts'
import type { TargetRegistry } from './targets/index.ts'
import { withTargetEnv } from './targets/index.ts'

/** What a rollback needs. */
export interface RollbackEnv {
  ledger: Ledger
  targets: TargetRegistry
  config: Config
  host: Context | undefined
  now?: () => number
}

/** The rollback result. */
export interface RollbackOutcome {
  ok: boolean
  journalId?: string
  restored?: unknown
  error?: string
}

/**
 * Roll one journal entry back.
 * @param env - the rollback environment.
 * @param journalId - the entry to revert.
 * @param appliedBy - who is rolling back.
 * @returns the result, including the compensating entry id.
 */
export async function rollbackJournal(env: RollbackEnv, journalId: string, appliedBy: 'user' | 'auto' = 'user'): Promise<RollbackOutcome> {
  const entry = env.ledger.listJournal().find(candidate => candidate.id === journalId)
  if (entry === undefined) return { ok: false, error: `journal entry not found: ${journalId}` }
  if (entry.rolledBackAt !== undefined) return { ok: false, error: 'journal entry is already rolled back' }
  const target = env.targets[entry.targetType]
  if (!target.reversible) return { ok: false, error: `target ${entry.targetType} is not reversible` }

  const now = (env.now ?? Date.now)()
  const restore = { ...entry.op, action: entry.before === undefined ? 'delete' as const : 'set' as const, value: entry.before }
  try {
    await withTargetEnv({ ledger: env.ledger, config: env.config, host: env.host }, () => target.write(restore))
  } catch (error) {
    return { ok: false, journalId, error: error instanceof Error ? error.message : String(error) }
  }

  const compensatingId = nextId('jrnl')
  await env.ledger.appendJournal({
    id: compensatingId,
    changeId: entry.changeId,
    ...entry.candidateId === undefined ? {} : { candidateId: entry.candidateId },
    targetType: entry.targetType,
    targetId: entry.targetId,
    op: restore,
    before: entry.after,
    after: entry.before,
    appliedAt: now,
    appliedBy,
    rollbackOf: entry.id,
  })
  await env.ledger.domain.table('journal').update(entry.id, current => ({ ...current, rolledBackAt: now }))
  return { ok: true, journalId: compensatingId, restored: entry.before }
}

/**
 * Roll back every journal entry applied at or after `since`, newest first.
 * @param env - the rollback environment.
 * @param since - the cutoff timestamp.
 * @param appliedBy - who is rolling back.
 * @returns the per-entry results.
 */
export async function rollbackSince(env: RollbackEnv, since: number, appliedBy: 'user' | 'auto' = 'user'): Promise<RollbackOutcome[]> {
  const entries = env.ledger.listJournal()
    .filter(entry => entry.appliedAt >= since && entry.rolledBackAt === undefined && entry.rollbackOf === undefined)
    .sort((left, right) => right.appliedAt - left.appliedAt)
  const results: RollbackOutcome[] = []
  for (const entry of entries) {
    results.push(await rollbackJournal(env, entry.id, appliedBy))
  }
  return results
}
