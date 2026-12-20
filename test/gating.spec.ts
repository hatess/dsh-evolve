/**
 * Auto gating: the effective mode, epsilon-greedy exploration, and the
 * automatic-rollback rule.
 *
 * @module dsh-evolve/test/gating.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { decideMode, shouldExplore, shouldAutoRollback, autoStateLabel } from '../src/host/confidence/gating.ts'
import { createFakeLedger } from './helpers/fake-domain.ts'
import type { PosteriorRecord } from '../src/host/ledger/domain.ts'

/** One posterior. */
function posterior(overrides: Partial<PosteriorRecord>): PosteriorRecord {
  return {
    key: 'k', changeType: 'prompt-tweak', targetId: 't', layer: 'config',
    alpha: 1, beta: 1, meanDeltaPct: 0, m2: 0, n: 0, mean: 0.5, ci95: [0, 1], trend: 'flat',
    autoEligible: false, lastObservedAt: 0, lastUpdatedAt: 0, ...overrides,
  }
}

test('auto mode degrades to confirm without a qualifying posterior', () => {
  const { ledger } = createFakeLedger()
  const policy = { ...ledger.readPolicy(), mode: 'auto' as const }
  assert.equal(decideMode(policy, undefined), 'confirm')
  assert.equal(decideMode(policy, posterior({ n: 10, mean: 0.8, ci95: [0.6, 0.9] })), 'auto')
})

test('a non-auto policy mode is returned unchanged', () => {
  const { ledger } = createFakeLedger()
  assert.equal(decideMode(ledger.readPolicy(), posterior({ n: 10, mean: 0.9, ci95: [0.8, 0.99] })), 'confirm')
})

test('a new change always explores', () => {
  const { ledger } = createFakeLedger()
  assert.equal(shouldExplore(ledger.readPolicy(), undefined), true)
  assert.equal(shouldExplore(ledger.readPolicy(), posterior({ n: 0 })), true)
})

test('epsilon-greedy exploration follows the injected random source', () => {
  const { ledger } = createFakeLedger()
  const policy = ledger.readPolicy()
  const seen = posterior({ n: 20, mean: 0.9, ci95: [0.8, 0.99] })
  assert.equal(shouldExplore(policy, seen, () => 0.01), true)
  assert.equal(shouldExplore(policy, seen, () => 0.99), false)
})

test('a significant regression triggers an automatic rollback', () => {
  assert.equal(shouldAutoRollback(-8, 0.2), true)
  assert.equal(shouldAutoRollback(-1, 0.2), false)
  assert.equal(shouldAutoRollback(-8, 0.9), false)
})

test('the auto state label reflects the posterior', () => {
  assert.equal(autoStateLabel(undefined), 'prior')
  assert.equal(autoStateLabel(posterior({})), 'prior')
  assert.equal(autoStateLabel(posterior({ n: 3 })), 'observing')
  assert.equal(autoStateLabel(posterior({ autoEligible: true })), 'auto_active')
  assert.equal(autoStateLabel(posterior({ demotedAt: 1 })), 'demoted')
})
