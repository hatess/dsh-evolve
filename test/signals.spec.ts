/**
 * Signal collection: T1 explicit feedback is first-class, T2 outcome signals
 * fire on the documented thresholds, and T3 only orders the queue.
 *
 * @module dsh-evolve/test/signals.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { collectSignals, describeSignal } from '../src/host/signals/collector.ts'
import type { SelfIterateMetricsState } from '../src/host/metrics/projection.ts'
import type { MetricWindow } from '../src/host/metrics/aggregator.ts'
import { computeMetrics } from '../src/host/metrics/definitions.ts'
import type { Counts } from '../src/host/ledger/domain.ts'

/** Build a state. */
function stateOf(overrides: Partial<SelfIterateMetricsState>): SelfIterateMetricsState {
  return {
    turns: 0, completed: 0, firstPass: 0, toolCalls: 0, toolErrors: 0, recurringErrors: 0,
    corrections: 0, feedbackPos: 0, feedbackNeg: 0, tokens: 0,
    taskClass: 'code', awaitingFirstTurn: false, turnHadToolError: false, lastAssistantSeq: null,
    errorSeen: {}, pendingCalls: {}, ...overrides,
  }
}

/** Build a window from counts. */
function windowOf(counts: Counts, taskClass = 'code'): MetricWindow {
  return { sessionId: 's1', taskClass, counts, metrics: computeMetrics(counts), si: 0.4 }
}

test('negative feedback is a T1 signal', () => {
  const state = stateOf({ feedbackNeg: 2, feedbackPos: 1 })
  const window = windowOf({ ...state, turns: 3 })
  const signals = collectSignals('s1', state, window, 1)
  const preference = signals.find(signal => signal.kind === 'preference')
  assert.ok(preference !== undefined)
  assert.equal(preference.tier, 'T1')
  assert.equal(preference.layer, 'memory')
})

test('a recurring tool error is a T2 failure-avoidance signal', () => {
  const state = stateOf({ toolCalls: 10, toolErrors: 4, recurringErrors: 3, errorSeen: { 'fs-read::ENOENT': 3 } })
  const window = windowOf({ ...state })
  const signals = collectSignals('s1', state, window, 1)
  const pitfall = signals.find(signal => signal.kind === 'failure-avoidance')
  assert.ok(pitfall !== undefined)
  assert.equal(pitfall.tier, 'T2')
  assert.equal(pitfall.targetId, 'fs-read::ENOENT')
})

test('a low first-pass rate is a T3 proxy signal that never reaches a posterior', () => {
  const state = stateOf({ turns: 6, completed: 6, firstPass: 1 })
  const window = windowOf({ ...state })
  const signals = collectSignals('s1', state, window, 1)
  const fewshot = signals.find(signal => signal.kind === 'fewshot-add')
  assert.ok(fewshot !== undefined)
  assert.equal(fewshot.tier, 'T3')
})

test('no signal fires without the minimum sample size', () => {
  const state = stateOf({ turns: 1 })
  const window = windowOf({ ...state })
  assert.deepEqual(collectSignals('s1', state, window, 1), [])
})

test('signals are ordered by severity and render readably', () => {
  const state = stateOf({ turns: 8, completed: 2, firstPass: 1, toolCalls: 12, toolErrors: 8, recurringErrors: 5, errorSeen: { 'bash::EACCES': 5 } })
  const window = windowOf({ ...state })
  const signals = collectSignals('s1', state, window, 1)
  assert.ok(signals.length >= 2)
  for (let index = 1; index < signals.length; index += 1) {
    assert.ok(signals[index - 1].severity >= signals[index].severity)
  }
  assert.ok(describeSignal(signals[0]).length > 0)
})
