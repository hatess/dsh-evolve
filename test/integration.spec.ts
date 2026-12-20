/**
 * End-to-end: a synthetic session state flows through signals → candidates →
 * application → measurement → posterior → experience.
 *
 * @module dsh-evolve/test/integration.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { createFakeLedger } from './helpers/fake-domain.ts'
import { createTargetRegistry } from '../src/host/apply/targets/index.ts'
import { resolveConfig } from '../src/host/config.ts'
import { propose, approveCandidate, measureNow } from '../src/host/loop.ts'
import type { Runtime } from '../src/host/runtime.ts'
import type { SelfIterateMetricsState } from '../src/host/metrics/projection.ts'
import type { MetricWindow } from '../src/host/metrics/aggregator.ts'
import { computeMetrics } from '../src/host/metrics/definitions.ts'

/** A synthetic state that fires several signals. */
const STATE: SelfIterateMetricsState = {
  turns: 8, completed: 2, firstPass: 1, toolCalls: 12, toolErrors: 8, recurringErrors: 5,
  corrections: 3, feedbackPos: 1, feedbackNeg: 2, tokens: 40_000,
  taskClass: 'code', awaitingFirstTurn: false, turnHadToolError: false, lastAssistantSeq: 9,
  errorSeen: { 'bash::EACCES': 5 }, pendingCalls: {},
}

/** A synthetic window over that state. */
const WINDOW: MetricWindow = { sessionId: 's1', taskClass: 'code', counts: {
  turns: 8, completed: 2, firstPass: 1, toolCalls: 12, toolErrors: 8, recurringErrors: 5,
  corrections: 3, feedbackPos: 1, feedbackNeg: 2, tokens: 40_000,
}, metrics: computeMetrics(STATE), si: 0.3 }

/** A fake runtime over a fake ledger. */
function fakeRuntime(): { runtime: Runtime; ledger: ReturnType<typeof createFakeLedger>['ledger'] } {
  const { ledger } = createFakeLedger()
  const ctx = {
    get: () => undefined,
    inject: (_names: string[], callback: (scope: unknown) => void) => callback({}),
    effect: (fn: () => unknown) => fn(),
    on: () => () => {},
  }
  const runtime = {
    ctx,
    config: resolveConfig(undefined),
    ledger,
    targets: createTargetRegistry(),
    projection: undefined,
    now: () => 1000,
    sessionOf: () => undefined,
    stateOf: () => STATE,
    windowOf: () => WINDOW,
    windows: () => [WINDOW],
    taskClassOf: () => 'code',
    knownTools: () => new Set(['bash', 'fs-read', 'web_search']),
  } as unknown as Runtime
  return { runtime, ledger }
}

test('the loop runs end to end', async () => {
  const { runtime, ledger } = fakeRuntime()

  const candidates = await propose(runtime, 's1')
  assert.ok(candidates.length >= 2)
  assert.ok(candidates.every(candidate => candidate.status === 'awaiting_review'))

  const target = candidates.find(candidate => candidate.targetType === 'prompt-section')
  assert.ok(target !== undefined)
  const applied = await approveCandidate(runtime, target.id, 'user')
  assert.equal(applied.ok, true)
  assert.equal(ledger.listJournal().length, 1)
  assert.equal(ledger.listOutcomes().length, 1)

  const measured = await measureNow(runtime)
  assert.ok(measured.measured.length >= 1)
  const outcome = ledger.listOutcomes()[0]
  assert.equal(outcome.status, 'measured')
  assert.ok(outcome.result !== undefined)
  assert.ok(ledger.listPosteriors().length >= 1)
})

test('a rejected candidate leaves no journal entry', async () => {
  const { runtime, ledger } = fakeRuntime()
  const candidates = await propose(runtime, 's1')
  const target = candidates.find(candidate => candidate.targetType === 'prompt-section')
  assert.ok(target !== undefined)
  const { rejectCandidate } = await import('../src/host/loop.ts')
  assert.equal(await rejectCandidate(runtime, target.id), true)
  assert.equal(ledger.listJournal().length, 0)
  assert.equal(ledger.getCandidate(target.id)?.status, 'rejected')
})

test('auto mode applies only posterior-qualified candidates', async () => {
  const { runtime, ledger } = fakeRuntime()
  await ledger.writePolicy({ ...ledger.readPolicy(), mode: 'auto' })
  const { runAuto } = await import('../src/host/loop.ts')
  const result = await runAuto(runtime)
  assert.ok(result.proposed >= 1)
  // No posterior exists yet, so nothing may auto-apply.
  assert.equal(result.applied, 0)
  assert.equal(ledger.listJournal().length, 0)
})

test('the smartness view marks under-sampled metrics as no-trend', async () => {
  const { runtime } = fakeRuntime()
  const { smartness } = await import('../src/host/insight/index.ts')
  const view = smartness(runtime)
  // S6 has 3 feedback samples and S7 has 2 completed turns, both below the
  // policy's minSamples of 5: their cards must show a dash, not an arrow.
  assert.equal(view.trends.S6_EFN, 'none')
  assert.equal(view.trends.S7_CPO, 'none')
  // S1 has 8 turns: it is above the sample floor, so it carries a direction.
  assert.notEqual(view.trends.S1_TSR, 'none')
  assert.equal(view.samples.S6_EFN, 3)
  assert.equal(view.directions.S4_ERR, 'lower')
})
