/**
 * Significance: the Beta summary, the binary update, and the Welford
 * accumulator.
 *
 * @module dsh-evolve/test/significance.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { betaSummary, updateBeta, welfordUpdate, welfordStdDev, posteriorFromDelta, trendOf } from '../src/host/outcomes/significance.ts'

test('a symmetric Beta has mean 0.5 and a symmetric interval', () => {
  const summary = betaSummary(1, 1)
  assert.equal(summary.mean, 0.5)
  assert.ok(summary.ci95[0] < 0.5 && summary.ci95[1] > 0.5)
})

test('more successes raise the mean and tighten the interval', () => {
  const weak = betaSummary(2, 2)
  const strong = betaSummary(20, 2)
  assert.ok(strong.mean > weak.mean)
  assert.ok(strong.ci95[1] - strong.ci95[0] < weak.ci95[1] - weak.ci95[0])
})

test('the binary update adds exactly one pseudo-count', () => {
  assert.deepEqual(updateBeta(1, 1, true), { alpha: 2, beta: 1 })
  assert.deepEqual(updateBeta(1, 1, false), { alpha: 1, beta: 2 })
})

test('Welford tracks the running mean and sample deviation', () => {
  let state = { mean: 0, m2: 0, n: 0 }
  for (const value of [2, 4, 4, 4, 5, 5, 7, 9]) state = welfordUpdate(state, value)
  assert.equal(state.n, 8)
  assert.equal(state.mean, 5)
  // Population deviation is exactly 2; the sample deviation is sqrt(32/7).
  assert.ok(Math.abs(Math.sqrt(state.m2 / state.n) - 2) < 1e-9)
  assert.ok(Math.abs(welfordStdDev(state) - Math.sqrt(32 / 7)) < 1e-9)
})

test('a delta moves the posterior in the right direction', () => {
  const improved = posteriorFromDelta(1, 1, 3)
  const worsened = posteriorFromDelta(1, 1, -3)
  const neutral = posteriorFromDelta(1, 1, 0)
  assert.ok(improved.mean > 0.5)
  assert.ok(worsened.mean < 0.5)
  assert.equal(neutral.mean, 0.5)
})

test('trend thresholds are respected', () => {
  assert.equal(trendOf(0.5, 0.6), 'rising')
  assert.equal(trendOf(0.6, 0.5), 'falling')
  assert.equal(trendOf(0.5, 0.505), 'flat')
})
