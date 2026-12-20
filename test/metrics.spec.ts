/**
 * Metrics: S1–S7 fold from counts, and SI is the documented weighted sum.
 *
 * @module dsh-evolve/test/metrics.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { computeMetrics, computeSi, addCounts, siDelta, EMPTY_COUNTS, METRIC_DIRECTION, LOWER_IS_BETTER, metricSamples, isMetricHealthy } from '../src/host/metrics/definitions.ts'
import type { Counts } from '../src/host/ledger/domain.ts'

const WEIGHTS = { S1: 0.3, S2: 0.2, S3: 0.15, S4: 0.15, S5: 0.1, S6: 0.1, S7: 0.1 }

test('S1–S7 fold from the window counts', () => {
  const metrics = computeMetrics({
    turns: 10,
    completed: 7,
    firstPass: 5,
    toolCalls: 20,
    toolErrors: 2,
    recurringErrors: 1,
    corrections: 1,
    feedbackPos: 4,
    feedbackNeg: 1,
    tokens: 19_600,
  })
  assert.equal(metrics.S1_TSR, 0.7)
  assert.equal(metrics.S2_FPR, 0.5)
  assert.equal(metrics.S3_TUQ, 0.9)
  assert.equal(metrics.S4_ERR, 0.05)
  assert.equal(metrics.S5_CD, 0.1)
  assert.equal(metrics.S6_EFN, 0.8)
  assert.equal(metrics.S7_CPO, 0.7)
})

test('empty counts produce zero metrics, not NaN', () => {
  const metrics = computeMetrics(EMPTY_COUNTS)
  for (const value of Object.values(metrics)) {
    assert.equal(Number.isNaN(value), false)
    assert.equal(value, 0)
  }
})

test('SI is the weighted sum with the inverted metrics', () => {
  const metrics = computeMetrics({ turns: 4, completed: 4, firstPass: 4, toolCalls: 4, toolErrors: 0, recurringErrors: 0, corrections: 0, feedbackPos: 4, feedbackNeg: 0, tokens: 0 })
  assert.equal(metrics.S1_TSR, 1)
  assert.equal(metrics.S3_TUQ, 1)
  assert.equal(metrics.S6_EFN, 1)
  assert.equal(computeSi(metrics, WEIGHTS), 1)
})

test('a worse window lowers SI', () => {
  const good = computeMetrics({ turns: 10, completed: 9, firstPass: 8, toolCalls: 10, toolErrors: 0, recurringErrors: 0, corrections: 0, feedbackPos: 9, feedbackNeg: 0, tokens: 1000 })
  const bad = computeMetrics({ turns: 10, completed: 3, firstPass: 1, toolCalls: 10, toolErrors: 6, recurringErrors: 4, corrections: 5, feedbackPos: 0, feedbackNeg: 5, tokens: 40_000 })
  assert.ok(computeSi(good, WEIGHTS) > computeSi(bad, WEIGHTS))
})

test('count blocks add and SI deltas are percentage points', () => {
  const left: Counts = { ...EMPTY_COUNTS, turns: 2, completed: 1 }
  const right: Counts = { ...EMPTY_COUNTS, turns: 3, completed: 2 }
  assert.deepEqual(addCounts(left, right), { ...EMPTY_COUNTS, turns: 5, completed: 3 })
  const delta = siDelta(0.5, 0.6)
  assert.ok(Math.abs(delta.delta - 0.1) < 1e-9)
  assert.ok(Math.abs(delta.deltaPct - 20) < 1e-9)
  assert.deepEqual(siDelta(0, 0.6), { delta: 0.6, deltaPct: 0 })
})

test('direction metadata marks exactly the three lower-is-better metrics', () => {
  assert.equal(METRIC_DIRECTION.S4_ERR, 'lower')
  assert.equal(METRIC_DIRECTION.S5_CD, 'lower')
  assert.equal(METRIC_DIRECTION.S7_CPO, 'lower')
  assert.equal(METRIC_DIRECTION.S1_TSR, 'higher')
  assert.equal(METRIC_DIRECTION.S6_EFN, 'higher')
  assert.deepEqual([...LOWER_IS_BETTER].sort(), ['S4_ERR', 'S5_CD', 'S7_CPO'])
})

test('health follows the metric direction, not the raw value', () => {
  // A zero error-recurrence rate is the best possible state.
  assert.equal(isMetricHealthy('S4_ERR', 0), true)
  assert.equal(isMetricHealthy('S4_ERR', 1), false)
  // A zero feedback-positive rate is the worst possible state.
  assert.equal(isMetricHealthy('S6_EFN', 0), false)
  assert.equal(isMetricHealthy('S6_EFN', 1), true)
  // Cost per outcome is lower-is-better.
  assert.equal(isMetricHealthy('S7_CPO', 0.1), true)
  assert.equal(isMetricHealthy('S7_CPO', 0.9), false)
})

test('sample counts come from the window counts, per metric', () => {
  const samples = metricSamples({
    ...EMPTY_COUNTS, turns: 7, completed: 3, toolCalls: 11, feedbackPos: 2, feedbackNeg: 1,
  })
  assert.equal(samples.S1_TSR, 7)
  assert.equal(samples.S2_FPR, 7)
  assert.equal(samples.S3_TUQ, 11)
  assert.equal(samples.S4_ERR, 11)
  assert.equal(samples.S5_CD, 7)
  assert.equal(samples.S6_EFN, 3)
  assert.equal(samples.S7_CPO, 3)
})
