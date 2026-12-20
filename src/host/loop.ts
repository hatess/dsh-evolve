/**
 * The learning loop: propose candidates from signals, approve/reject/dry-run
 * them, apply them through the applier, and advance the outcome → posterior →
 * experience chain. This is the only place that mutates the loop's state.
 *
 * @module dsh-evolve/host/loop
 */

import type { CandidateRecord, ExperienceRecord, OutcomeRecord, PosteriorRecord } from './ledger/domain.ts'
import { nextId } from './ledger/store.ts'
import type { Runtime } from './runtime.ts'
import { collectSignals } from './signals/collector.ts'
import { generateHypotheses } from './proposal/generator.ts'
import { designChangeSet } from './proposal/designer.ts'
import { renderDryRun } from './proposal/diff.ts'
import { applyChangeSet } from './apply/applier.ts'
import type { ApplyOutcome } from './apply/applier.ts'
import { withTargetEnv } from './apply/targets/index.ts'
import { advanceOutcomes } from './outcomes/observer.ts'
import { updatePosterior } from './confidence/posteriors.ts'
import { distillAll } from './memory/distiller.ts'
import { effectiveMode, autoEligible } from './guard/policy.ts'

/** The statuses that block a duplicate candidate. */
const OPEN_STATUSES = new Set(['observed', 'proposed', 'dry_ran', 'awaiting_review', 'applying', 'observing'])

/**
 * Collect signals and turn them into candidates.
 * @param runtime - the runtime.
 * @param sessionId - the session to inspect; omitted inspects every live session.
 * @returns the new candidates.
 */
export async function propose(runtime: Runtime, sessionId?: string): Promise<CandidateRecord[]> {
  const policy = runtime.ledger.readPolicy()
  if (!policy.enabled) return []
  // `off` neither proposes nor applies; `dry-run` still designs candidates, it
  // only refuses to apply them (the gate enforces that).
  if (policy.mode === 'off') return []
  const sessionIds = sessionId === undefined
    ? runtime.windows().map(window => window.sessionId)
    : [sessionId]
  const existing = new Set(
    runtime.ledger.listCandidates()
      .filter(candidate => OPEN_STATUSES.has(candidate.status))
      .map(candidate => `${candidate.kind}::${candidate.targetId}`),
  )
  const created: CandidateRecord[] = []
  for (const id of sessionIds) {
    const state = runtime.stateOf(id)
    const window = runtime.windowOf(id)
    if (state === undefined || window === undefined) continue
    const signals = collectSignals(id, state, window, runtime.now())
    const hypotheses = generateHypotheses(signals)
    for (const hypothesis of hypotheses) {
      const key = `${hypothesis.kind}::${hypothesis.targetId}`
      if (existing.has(key)) continue
      const changeSet = designChangeSet(hypothesis, runtime.now(), undefined, { knownTools: runtime.knownTools() })
      if (changeSet === undefined) {
        // Either the summary was empty or the generated content was only a
        // restatement. Neither belongs in the review queue.
        console.warn(`[Evolve] rejected hypothesis ${hypothesis.id}: no actionable instruction for ${hypothesis.kind}/${hypothesis.expected.metric}`)
        continue
      }
      const candidate: CandidateRecord = {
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
        status: 'awaiting_review',
        changeId: changeSet.id,
        createdAt: runtime.now(),
        updatedAt: runtime.now(),
      }
      await runtime.ledger.putChange({ ...changeSet, candidateId: candidate.id, status: 'awaiting_review' })
      await runtime.ledger.putCandidate(candidate)
      existing.add(key)
      created.push(candidate)
    }
  }
  return created
}

/** The change set of one candidate. */
function changeOf(runtime: Runtime, candidate: CandidateRecord) {
  if (candidate.changeId === undefined) return undefined
  return runtime.ledger.getChange(candidate.changeId)
}

/**
 * Approve one candidate and apply it.
 * @param runtime - the runtime.
 * @param candidateId - the candidate to apply.
 * @param appliedBy - who applies it.
 * @returns the application result.
 */
export async function approveCandidate(runtime: Runtime, candidateId: string, appliedBy: 'user' | 'auto' = 'user'): Promise<ApplyOutcome> {
  // One candidate is applied at most once: the status check and the in-flight
  // mark run inside a per-candidate lock, so two concurrent approvals cannot
  // both see `awaiting_review`.
  return withCandidateLock(candidateId, async () => {
    const candidate = runtime.ledger.getCandidate(candidateId)
    if (candidate === undefined) return { ok: false, error: `candidate not found: ${candidateId}` }
    if (candidate.status === 'applying' || candidate.status === 'applied' || candidate.status === 'observing') {
      return { ok: false, error: `candidate is already ${candidate.status}` }
    }
    if (candidate.status === 'rejected' || candidate.status === 'rolled_back' || candidate.status === 'failed') {
      return { ok: false, error: `candidate is ${candidate.status}` }
    }
    const change = changeOf(runtime, candidate)
    if (change === undefined) return { ok: false, error: 'candidate has no change set' }
    const posterior = runtime.ledger.getPosterior(`${change.changeType}::${change.targetId}`)
    const mode = effectiveMode(runtime.ledger.readPolicy(), posterior)
    const sessionId = runtime.windows().find(window => window.taskClass === runtime.taskClassOf(candidate.targetId))?.sessionId
      ?? runtime.windows()[0]?.sessionId
    // Mark in-flight before the (globally serialized) application, so a second
    // approval of this candidate is refused even while the first is running.
    await runtime.ledger.putCandidate({ ...candidate, status: 'applying', updatedAt: runtime.now() })
    const result = await applyChangeSet(
      {
        ledger: runtime.ledger,
        targets: runtime.targets,
        config: runtime.config,
        host: runtime.ctx,
        sessionId: sessionId ?? candidate.targetId,
        taskClass: sessionId === undefined ? 'general' : runtime.taskClassOf(sessionId),
        baseline: sessionId === undefined ? undefined : runtime.windowOf(sessionId),
        now: runtime.now,
      },
      change,
      { appliedBy, mode, evidence: candidate.evidence, candidateId: candidate.id },
    )
    if (!result.ok) {
      // A mode refusal is not a rejection: `dry-run` and `off` never write, so
      // the candidate stays waiting for the user to switch the mode. Any other
      // failure keeps the existing `rejected` behaviour.
      const policyMode = runtime.ledger.readPolicy().mode
      const keepStatus = policyMode === 'dry-run' || policyMode === 'off'
      const current = runtime.ledger.getCandidate(candidateId) ?? candidate
      await runtime.ledger.putCandidate({
        ...current,
        status: keepStatus ? candidate.status : 'rejected',
        updatedAt: runtime.now(),
      })
    }
    return result
  })
}

/** Per-candidate serialization chains, so one candidate cannot be applied twice. */
const candidateChains = new Map<string, Promise<void>>()

/** Run `operation` after every earlier approval of the same candidate. */
function withCandidateLock<T>(candidateId: string, operation: () => Promise<T>): Promise<T> {
  const tail = candidateChains.get(candidateId) ?? Promise.resolve()
  const result = tail.then(operation)
  const chain = result.then(() => undefined, () => undefined)
  candidateChains.set(candidateId, chain)
  void chain.then(() => {
    if (candidateChains.get(candidateId) === chain) candidateChains.delete(candidateId)
  })
  return result
}

/**
 * Reject one candidate.
 * @param runtime - the runtime.
 * @param candidateId - the candidate to reject.
 * @returns whether a candidate was rejected.
 */
export async function rejectCandidate(runtime: Runtime, candidateId: string): Promise<boolean> {
  const candidate = runtime.ledger.getCandidate(candidateId)
  if (candidate === undefined) return false
  await runtime.ledger.putCandidate({ ...candidate, status: 'rejected', updatedAt: runtime.now() })
  return true
}

/**
 * Preview one candidate without applying it.
 * @param runtime - the runtime.
 * @param candidateId - the candidate to preview.
 * @returns the dry-run diff.
 */
export async function dryRunCandidate(runtime: Runtime, candidateId: string): Promise<{ ok: boolean; output?: string; error?: string }> {
  const candidate = runtime.ledger.getCandidate(candidateId)
  if (candidate === undefined) return { ok: false, error: `candidate not found: ${candidateId}` }
  const change = changeOf(runtime, candidate)
  if (change === undefined) return { ok: false, error: 'candidate has no change set' }
  const reads: Record<string, unknown> = {}
  // `read` needs the target env bound, exactly like the applier's `before`
  // snapshot; without it every adapter throws `target env is not bound`.
  const env = { ledger: runtime.ledger, config: runtime.config, host: runtime.ctx }
  for (const op of change.ops) {
    const target = runtime.targets[op.targetType]
    reads[`${op.targetType}/${op.targetId}`] = withTargetEnv(env, () => target.read(op))
  }
  const output = renderDryRun(change.ops, reads)
  await runtime.ledger.putCandidate({ ...candidate, status: 'dry_ran', dryRunOutput: output, updatedAt: runtime.now() })
  return { ok: true, output }
}

/**
 * Advance every open outcome, fold the measured ones into posteriors, and
 * distill the verified ones into the experience library.
 * @param runtime - the runtime.
 * @returns what changed.
 */
export async function measureNow(runtime: Runtime): Promise<{ measured: OutcomeRecord[]; posteriors: PosteriorRecord[]; experiences: ExperienceRecord[] }> {
  const now = runtime.now()
  const measured = advanceOutcomes(runtime.ledger, runtime.windows(), now)
  const posteriors: PosteriorRecord[] = []
  for (const outcome of measured) {
    const posterior = updatePosterior(runtime.ledger, outcome, now)
    if (posterior !== undefined) {
      await runtime.ledger.putPosterior(posterior)
      posteriors.push(posterior)
    }
  }
  const experiences = distillAll(runtime.ledger, runtime.ledger.readPolicy(), now)
  return { measured, posteriors, experiences }
}

/**
 * One auto-mode pass: propose, then apply only the candidates whose posterior
 * already unlocks auto for their layer. In every other mode this is a no-op.
 * @param runtime - the runtime.
 * @returns how many candidates were proposed and applied.
 */
export async function runAuto(runtime: Runtime): Promise<{ proposed: number; applied: number }> {
  const policy = runtime.ledger.readPolicy()
  if (!policy.enabled || policy.mode !== 'auto') return { proposed: 0, applied: 0 }
  const created = await propose(runtime)
  let applied = 0
  for (const candidate of created) {
    const posterior = runtime.ledger.getPosterior(`${candidate.kind}::${candidate.targetId}`)
    if (!autoEligible(policy, posterior)) continue
    const result = await approveCandidate(runtime, candidate.id, 'auto')
    if (result.ok) applied += 1
  }
  return { proposed: created.length, applied }
}
