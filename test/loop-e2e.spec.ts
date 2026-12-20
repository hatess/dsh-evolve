/**
 * End-to-end: a real signal becomes a candidate whose change set carries the
 * hypothesis's expected metric, the written value is an executable instruction,
 * and the measured outcome uses THAT metric with the correct direction.
 *
 * This is the acceptance test for "the loop actually produces a non-neutral
 * conclusion": a `down` metric must measure an improvement when it falls.
 *
 * @module dsh-evolve/test/loop-e2e.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { createFakeLedger } from './helpers/fake-domain.ts'
import { createTargetRegistry } from '../src/host/apply/targets/index.ts'
import { resolveConfig } from '../src/host/config.ts'
import { approveCandidate, measureNow, propose } from '../src/host/loop.ts'
import { isActionable } from '../src/host/proposal/instructions.ts'
import { COST_DISCIPLINE_SECTION } from '../src/host/proposal/designer.ts'
import { computeMetrics } from '../src/host/metrics/definitions.ts'
import type { Counts } from '../src/host/ledger/domain.ts'
import type { MetricWindow } from '../src/host/metrics/aggregator.ts'
import type { SelfIterateMetricsState } from '../src/host/metrics/projection.ts'
import type { Runtime } from '../src/host/runtime.ts'

/** A fake runtime whose window can be replaced between steps. */
function makeRuntime(counts: Counts, taskClass = 'code', errorSeen: Record<string, number> = {}) {
  const { ledger } = createFakeLedger()
  const state: SelfIterateMetricsState = {
    ...counts,
    taskClass,
    awaitingFirstTurn: false,
    turnHadToolError: false,
    lastAssistantSeq: null,
    errorSeen,
    pendingCalls: {},
  }
  let window: MetricWindow = { sessionId: 's1', taskClass, counts, metrics: computeMetrics(counts), si: 0.3 }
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
    stateOf: () => state,
    windowOf: () => window,
    windows: () => [window],
    taskClassOf: () => taskClass,
    knownTools: () => new Set(['bash', 'fs-read', 'web_search']),
  } as unknown as Runtime
  return {
    runtime,
    ledger,
    /** Replace the current window, simulating the treatment period. */
    setWindow(next: Counts) {
      window = { sessionId: 's1', taskClass, counts: next, metrics: computeMetrics(next), si: 0.3 }
    },
  }
}

/** The text of the first op of one change set. */
function opText(ledger: ReturnType<typeof createFakeLedger>['ledger'], changeId: string | undefined): string {
  assert.ok(changeId !== undefined)
  const change = ledger.getChange(changeId)
  assert.ok(change !== undefined)
  const value = change.ops[0]?.value
  assert.ok(value !== null && typeof value === 'object')
  const text = (value as Record<string, unknown>).text ?? (value as Record<string, unknown>).whenToUse
  assert.equal(typeof text, 'string')
  return text as string
}

test('an S5_CD correction-density candidate measures its own metric and improves when it falls', async () => {
  // 2 corrections over 4 turns = 0.5, which fires the S5_CD rule.
  const baseline: Counts = {
    turns: 4, completed: 3, firstPass: 2, toolCalls: 4, toolErrors: 0, recurringErrors: 0,
    corrections: 2, feedbackPos: 1, feedbackNeg: 0, tokens: 1000,
  }
  const { runtime, ledger, setWindow } = makeRuntime(baseline)

  const candidates = await propose(runtime, 's1')
  const target = candidates.find(candidate => candidate.expected.metric === 'S5_CD')
  assert.ok(target !== undefined, 'expected an S5_CD candidate')
  assert.equal(target.expected.direction, 'down')
  assert.ok(target.expected.minDeltaPct >= 10)

  // The written value must be an executable instruction, not a restatement.
  const text = opText(ledger, target.changeId)
  assert.ok(isActionable(text), `not actionable: ${text}`)
  assert.notEqual(text.trim(), target.summary.trim())
  assert.ok(text.includes('不要'), 'the instruction should carry a rule')

  const applied = await approveCandidate(runtime, target.id, 'user')
  assert.equal(applied.ok, true, applied.error)

  // Treatment: 1 correction over 5 turns = 0.2.
  setWindow({ ...baseline, turns: 5, corrections: 1 })
  const measured = await measureNow(runtime)
  assert.ok(measured.measured.length >= 1)

  const outcome = ledger.listOutcomes().find(item => item.changeId === applied.changeId)
  assert.ok(outcome !== undefined)
  assert.equal(outcome.status, 'measured')
  assert.equal(outcome.expectedMetric, 'S5_CD')
  assert.equal(outcome.result?.metric, 'S5_CD')
  assert.equal(outcome.result?.verdict, 'improved')
  assert.ok(outcome.result!.deltaPct < 0, `expected a negative delta, got ${outcome.result!.deltaPct}`)
  assert.ok(outcome.treatmentWindow !== null)
  assert.equal(outcome.treatmentWindow?.endSeq, 5)
})

test('an S7_CPO cost candidate measures its own metric and improves when it falls', async () => {
  // 20000 tokens over 3 completed turns = 6667 per turn, normalised to 1.0.
  const baseline: Counts = {
    turns: 6, completed: 3, firstPass: 3, toolCalls: 6, toolErrors: 1, recurringErrors: 0,
    corrections: 0, feedbackPos: 2, feedbackNeg: 0, tokens: 20_000,
  }
  const { runtime, ledger, setWindow } = makeRuntime(baseline)

  const candidates = await propose(runtime, 's1')
  const target = candidates.find(candidate => candidate.expected.metric === 'S7_CPO')
  assert.ok(target !== undefined, 'expected an S7_CPO candidate')
  assert.equal(target.expected.direction, 'down')

  const applied = await approveCandidate(runtime, target.id, 'user')
  assert.equal(applied.ok, true, applied.error)

  // Treatment: 8400 tokens over 3 completed turns = 2800, normalised to 0.7.
  setWindow({ ...baseline, tokens: 8400 })
  await measureNow(runtime)

  const outcome = ledger.listOutcomes().find(item => item.changeId === applied.changeId)
  assert.ok(outcome !== undefined)
  assert.equal(outcome.result?.metric, 'S7_CPO')
  assert.equal(outcome.result?.verdict, 'improved')
  assert.ok(outcome.result!.deltaPct < 0)
})

test('the virtual token-budget target is mapped to a real prompt section', async () => {
  const baseline: Counts = {
    turns: 6, completed: 3, firstPass: 3, toolCalls: 6, toolErrors: 1, recurringErrors: 0,
    corrections: 0, feedbackPos: 2, feedbackNeg: 0, tokens: 20_000,
  }
  const { runtime, ledger, setWindow } = makeRuntime(baseline)
  const candidates = await propose(runtime, 's1')
  const cost = candidates.find(candidate => candidate.expected.metric === 'S7_CPO')
  assert.ok(cost !== undefined)

  const change = ledger.getChange(cost.changeId)
  assert.ok(change !== undefined)
  // The strategy record would never be read by anything; the rule belongs in
  // the prompt instead.
  assert.equal(change.targetId, COST_DISCIPLINE_SECTION)
  assert.equal(change.ops[0]?.targetType, 'prompt-section')
  assert.equal(change.layer, 'config')
  assert.equal(change.expected.metric, 'S7_CPO')
})

test('a tool-strategy target that is a real tool stays a strategy', async () => {
  const baseline: Counts = {
    turns: 6, completed: 5, firstPass: 4, toolCalls: 8, toolErrors: 5, recurringErrors: 3,
    corrections: 0, feedbackPos: 3, feedbackNeg: 0, tokens: 2000,
  }
  const { runtime, ledger } = makeRuntime(baseline, 'code', { 'bash::EACCES': 3 })
  const candidates = await propose(runtime, 's1')
  const strategy = candidates.find(candidate => candidate.expected.metric === 'S3_TUQ')
  assert.ok(strategy !== undefined, 'expected an S3_TUQ candidate')
  const change = ledger.getChange(strategy.changeId)
  assert.ok(change !== undefined)
  assert.equal(change.ops[0]?.targetType, 'tool-strategy')
  assert.equal(change.targetId, 'bash')
})
