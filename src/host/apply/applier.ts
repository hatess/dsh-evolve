/**
 * The applier: validate → gate → write each op → journal → register the outcome
 * observation. A change without a journal entry or without an outcome is a bug
 * (architecture §5.3 invariants 2–3).
 *
 * @module dsh-evolve/host/apply/applier
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Config } from '../config.ts'
import type { Mode, PosteriorRecord } from '../ledger/domain.ts'
import type { Ledger } from '../ledger/store.ts'
import { nextId } from '../ledger/store.ts'
import type { MetricWindow } from '../metrics/aggregator.ts'
import { validateChangeSet } from '../proposal/changeset.ts'
import type { ChangeSet } from '../proposal/changeset.ts'
import { evaluateGate } from '../guard/policy.ts'
import type { TargetRegistry } from './targets/index.ts'
import { withTargetEnv } from './targets/index.ts'

/** What the applier needs. */
export interface ApplierEnv {
  ledger: Ledger
  targets: TargetRegistry
  config: Config
  host: Context | undefined
  sessionId: string
  taskClass: string
  /** The window the change is measured against. */
  baseline: MetricWindow | undefined
  now?: () => number
}

/** One application request. */
export interface ApplyOptions {
  appliedBy: 'user' | 'auto'
  mode: Mode
  evidence: readonly string[]
  candidateId?: string
}

/** The application result. */
export interface ApplyOutcome {
  ok: boolean
  changeId?: string
  outcomeId?: string
  error?: string
}

/** The posterior key of one change type and target. */
export function posteriorKeyOf(changeType: string, targetId: string): string {
  return `${changeType}::${targetId}`
}

/**
 * One process-local mutex around the whole gate → write → journal sequence.
 *
 * The drift budget is GLOBAL (`maxChangesPerWindow` per window), so a
 * per-target lock would still let two different targets pass the budget check
 * concurrently and overshoot it. Applications are rare — a handful per window —
 * so serializing every application costs nothing measurable and makes the
 * check-then-act atomic. The same lock also covers the per-target cooldown.
 *
 * Trade-off: applications to different targets do not run in parallel. That is
 * deliberate; correctness of the budget outranks the throughput of a loop that
 * applies at most `maxChangesPerWindow` changes per day.
 */
let applyChain: Promise<void> = Promise.resolve()

/** Run `operation` after every earlier application has fully settled. */
function withApplyLock<T>(operation: () => Promise<T>): Promise<T> {
  const result = applyChain.then(operation)
  // The chain continues regardless of this operation's outcome, so one failure
  // never poisons later callers.
  applyChain = result.then(() => undefined, () => undefined)
  return result
}

/**
 * Apply one change set.
 * @param env - the applier environment.
 * @param changeSet - the change set to apply.
 * @param options - who applies it and the evidence it rests on.
 * @returns the result, including the registered outcome id.
 */
export async function applyChangeSet(env: ApplierEnv, changeSet: ChangeSet, options: ApplyOptions): Promise<ApplyOutcome> {
  const problems = validateChangeSet(changeSet)
  if (problems.length > 0) return { ok: false, error: problems.join('; ') }
  // The gate, the writes, and the journal append run as one critical section.
  return withApplyLock(() => applyLocked(env, changeSet, options))
}

/** The critical section: gate → write → journal → outcome. */
async function applyLocked(env: ApplierEnv, changeSet: ChangeSet, options: ApplyOptions): Promise<ApplyOutcome> {
  const now = (env.now ?? Date.now)()
  const posterior: PosteriorRecord | undefined = env.ledger.getPosterior(posteriorKeyOf(changeSet.changeType, changeSet.targetId))
  const gate = evaluateGate({
    policy: env.ledger.readPolicy(),
    changeSet,
    posterior,
    evidence: options.evidence,
    now,
    ledger: env.ledger,
    mode: options.mode,
    appliedBy: options.appliedBy,
  })
  if (!gate.ok) return { ok: false, changeId: changeSet.id, error: gate.reason }

  const outcomeId = nextId('outc')
  const journalIds: string[] = []
  try {
    for (const op of changeSet.ops) {
      const target = env.targets[op.targetType]
      const before = withTargetEnv({ ledger: env.ledger, config: env.config, host: env.host }, () => target.read(op))
      await withTargetEnv({ ledger: env.ledger, config: env.config, host: env.host }, () => target.write(op))
      const journalId = nextId('jrnl')
      journalIds.push(journalId)
      await env.ledger.appendJournal({
        id: journalId,
        changeId: changeSet.id,
        ...options.candidateId === undefined ? {} : { candidateId: options.candidateId },
        targetType: op.targetType,
        targetId: op.targetId,
        op,
        before,
        after: op.value,
        appliedAt: now,
        appliedBy: options.appliedBy,
        outcomeId,
      })
    }
  } catch (error) {
    await env.ledger.putChange({ ...changeSet, status: 'failed' })
    return { ok: false, changeId: changeSet.id, error: error instanceof Error ? error.message : String(error) }
  }

  await env.ledger.putChange({ ...changeSet, status: 'applied', appliedAt: now })
  const candidate = options.candidateId === undefined ? undefined : env.ledger.getCandidate(options.candidateId)
  if (candidate !== undefined) {
    await env.ledger.putCandidate({ ...candidate, status: 'observing', changeId: changeSet.id, updatedAt: now })
  }

  const baseline = env.baseline
  const baselineEnd = baseline?.counts.turns ?? 0
  await env.ledger.putOutcome({
    id: outcomeId,
    changeId: changeSet.id,
    hypothesisId: changeSet.hypothesisId,
    changeType: changeSet.changeType,
    targetId: changeSet.targetId,
    layer: changeSet.layer,
    taskClass: env.taskClass,
    baselineWindow: baseline === undefined
      ? { startSeq: 0, endSeq: 0, metrics: {}, si: 0 }
      : { startSeq: 0, endSeq: baselineEnd, metrics: baseline.metrics, si: baseline.si },
    // The treatment window opens where the baseline ended; measuring extends
    // its end as the session accumulates turns.
    treatmentWindow: { startSeq: baselineEnd, endSeq: baselineEnd },
    status: 'registered',
    // The metric and direction the hypothesis named, so measurement never
    // guesses from the change type.
    expectedMetric: changeSet.expected.metric,
    expectedDirection: changeSet.expected.direction,
    expectedMinDeltaPct: changeSet.expected.minDeltaPct,
    registeredAt: now,
  })

  return { ok: true, changeId: changeSet.id, outcomeId }
}

/** The journal ids of one change, in application order. */
export function journalIdsOf(ledger: Ledger, changeId: string): string[] {
  return ledger.listJournal().filter(entry => entry.changeId === changeId).map(entry => entry.id)
}
