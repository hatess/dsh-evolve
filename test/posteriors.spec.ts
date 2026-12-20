/**
 * Posteriors: the Beta update, the Welford delta mean, decay toward the prior,
 * and the eligibility refresh after a policy change.
 *
 * @module dsh-evolve/test/posteriors.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { priorPosterior, updatePosterior, decayPosterior, refreshEligibility } from '../src/host/confidence/posteriors.ts'
import { createFakeLedger } from './helpers/fake-domain.ts'
import type { OutcomeRecord } from '../src/host/ledger/domain.ts'

/** One measured outcome. */
function outcome(overrides: Partial<OutcomeRecord> = {}): OutcomeRecord {
  return {
    id: 'outc_1', changeId: 'chg_1', hypothesisId: 'hyp_1', changeType: 'prompt-tweak', targetId: 'system-prompt',
    layer: 'config', taskClass: 'code',
    baselineWindow: { startSeq: 0, endSeq: 3, metrics: { S1_TSR: 0.4 }, si: 0.4 },
    treatmentWindow: null, status: 'measured',
    result: { metric: 'S1_TSR', baseline: 0.4, treatment: 0.7, delta: 0.3, deltaPct: 75, significance: 0.66, n: 4, verdict: 'improved' },
    registeredAt: 1, measuredAt: 2, ...overrides,
  }
}

test('a fresh posterior is the prior', () => {
  const prior = priorPosterior('prompt-tweak', 'system-prompt', 'config')
  assert.equal(prior.alpha, 1)
  assert.equal(prior.beta, 1)
  assert.equal(prior.mean, 0.5)
  assert.equal(prior.autoEligible, false)
})

test('an improved outcome raises the posterior mean', async () => {
  const { ledger } = createFakeLedger()
  const updated = updatePosterior(ledger, outcome(), 10)
  assert.ok(updated !== undefined)
  assert.ok(updated.mean > 0.5)
  assert.equal(updated.n, 1)
  assert.ok(Math.abs(updated.meanDeltaPct - 75) < 1e-9)
})

test('a worsened outcome lowers the posterior mean', async () => {
  const { ledger } = createFakeLedger()
  const updated = updatePosterior(ledger, outcome({ result: { metric: 'S1_TSR', baseline: 0.7, treatment: 0.4, delta: -0.3, deltaPct: -43, significance: 0.3, n: 4, verdict: 'worsened' } }), 10)
  assert.ok(updated !== undefined)
  assert.ok(updated.mean < 0.5)
})

test('an unmeasured outcome does not touch the posterior', async () => {
  const { ledger } = createFakeLedger()
  assert.equal(updatePosterior(ledger, outcome({ status: 'expired', result: undefined }), 10), undefined)
})

test('decay pulls a stale posterior toward the prior', () => {
  const record = { ...priorPosterior('prompt-tweak', 't', 'config'), alpha: 10, beta: 2, mean: 0.8, n: 11, lastObservedAt: 1 }
  const fresh = decayPosterior(record, 2, 1_000_000)
  assert.equal(fresh.alpha, 10)
  const stale = decayPosterior(record, 1_000_001, 1_000_000)
  assert.ok(stale.alpha < 10)
  assert.ok(stale.alpha > 1)
})

test('refreshEligibility flips auto when the policy unlocks it', async () => {
  const { ledger } = createFakeLedger()
  const updated = updatePosterior(ledger, outcome(), 10)
  assert.ok(updated !== undefined)
  await ledger.putPosterior({ ...updated, n: 10, mean: 0.9, ci95: [0.8, 0.99] })
  const policy = { ...ledger.readPolicy(), mode: 'auto' as const }
  await ledger.writePolicy(policy)
  const changed = refreshEligibility(ledger, 20)
  assert.ok(changed.length >= 1)
  assert.equal(ledger.getPosterior('prompt-tweak::system-prompt')?.autoEligible, true)
})
