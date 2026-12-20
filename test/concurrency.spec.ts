/**
 * Concurrency: the gate → write → journal sequence is one critical section, so
 * the drift budget and the per-target cooldown cannot be raced past, and one
 * candidate cannot be applied twice.
 *
 * @module dsh-evolve/test/concurrency.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { applyChangeSet } from '../src/host/apply/applier.ts'
import { createTargetRegistry } from '../src/host/apply/targets/index.ts'
import { createFakeLedger } from './helpers/fake-domain.ts'
import { resolveConfig } from '../src/host/config.ts'
import { createChangeSet } from '../src/host/proposal/changeset.ts'
import { approveCandidate } from '../src/host/loop.ts'
import type { Runtime } from '../src/host/runtime.ts'
import type { Hypothesis } from '../src/host/signals/taxonomy.ts'

/** One prompt-section hypothesis. */
const HYPOTHESIS: Hypothesis = {
  id: 'hyp_1',
  kind: 'prompt-tweak',
  layer: 'config',
  targetId: 'system-prompt',
  targetType: 'prompt-section',
  summary: '调整提示词',
  expected: { metric: 'S1_TSR', direction: 'up', minDeltaPct: 5 },
  falsifier: '若任务成功率未提升则假设不成立',
  evidence: ['turn/end completed 1/3'],
  confidence: 0.5,
}

/** One change set for the hypothesis. */
function changeSet() {
  return createChangeSet(HYPOTHESIS, [{ targetType: 'prompt-section', targetId: 'system-prompt', action: 'set', value: { text: '新的提示词' } }], 1)
}

/** An applier env over a fake ledger with the cooldown disabled. */
async function env() {
  const { ledger } = createFakeLedger()
  await ledger.writePolicy({ ...ledger.readPolicy(), cooldownMs: 0, maxChangesPerWindow: 5 })
  return {
    ledger,
    targets: createTargetRegistry(),
    config: resolveConfig(undefined),
    host: undefined,
    sessionId: 's1',
    taskClass: 'code',
    baseline: undefined,
    now: () => 1000,
  }
}

test('10 concurrent applications of one target respect the drift budget', async () => {
  const context = await env()
  const results = await Promise.all(
    Array.from({ length: 10 }, () => applyChangeSet(context, changeSet(), { appliedBy: 'user', mode: 'confirm', evidence: ['e'] })),
  )
  const succeeded = results.filter(result => result.ok).length
  assert.ok(succeeded <= 5, `expected at most 5 successes, got ${succeeded}`)
  assert.ok(succeeded > 0, 'expected at least one success')
  // Every success leaves exactly one journal entry, and nothing else does.
  assert.equal(context.ledger.listJournal().length, succeeded)
  // The failures name the budget, not a crash.
  const failures = results.filter(result => !result.ok)
  assert.ok(failures.every(result => result.error?.includes('budget') === true), failures.map(result => result.error).join(' | '))
})

test('concurrent applications of different targets still share one budget', async () => {
  const context = await env()
  const other = createChangeSet({ ...HYPOTHESIS, id: 'hyp_2', targetId: 'other-section' }, [{ targetType: 'prompt-section', targetId: 'other-section', action: 'set', value: { text: 'y' } }], 1)
  const results = await Promise.all([
    ...Array.from({ length: 4 }, () => applyChangeSet(context, changeSet(), { appliedBy: 'user', mode: 'confirm', evidence: ['e'] })),
    ...Array.from({ length: 4 }, () => applyChangeSet(context, other, { appliedBy: 'user', mode: 'confirm', evidence: ['e'] })),
  ])
  const succeeded = results.filter(result => result.ok).length
  assert.ok(succeeded <= 5, `expected at most 5 successes across targets, got ${succeeded}`)
  assert.equal(context.ledger.listJournal().length, succeeded)
})

test('two concurrent approvals of one candidate apply it once', async () => {
  const { ledger } = createFakeLedger()
  const change = changeSet()
  const candidate = {
    id: 'cand_1',
    hypothesisId: HYPOTHESIS.id,
    kind: HYPOTHESIS.kind,
    layer: HYPOTHESIS.layer,
    targetId: HYPOTHESIS.targetId,
    targetType: HYPOTHESIS.targetType,
    summary: HYPOTHESIS.summary,
    expected: HYPOTHESIS.expected,
    falsifier: HYPOTHESIS.falsifier,
    evidence: HYPOTHESIS.evidence,
    status: 'awaiting_review' as const,
    changeId: change.id,
    createdAt: 1,
    updatedAt: 1,
  }
  await ledger.putChange({ ...change, candidateId: candidate.id, status: 'awaiting_review' })
  await ledger.putCandidate(candidate)

  const runtime = {
    ctx: { get: () => undefined, inject: (_names: string[], callback: (scope: unknown) => void) => callback({}), effect: (fn: () => unknown) => fn(), on: () => () => {} },
    config: resolveConfig(undefined),
    ledger,
    targets: createTargetRegistry(),
    projection: undefined,
    now: () => 1000,
    sessionOf: () => undefined,
    stateOf: () => undefined,
    windowOf: () => undefined,
    windows: () => [],
    taskClassOf: () => 'code',
  } as unknown as Runtime

  const results = await Promise.all([approveCandidate(runtime, candidate.id), approveCandidate(runtime, candidate.id)])
  assert.equal(results.filter(result => result.ok).length, 1)
  assert.equal(ledger.listJournal().length, 1)
  assert.equal(ledger.getCandidate(candidate.id)?.status, 'observing')
})
