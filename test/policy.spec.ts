/**
 * The governance gate: forbidden targets, the allow list, evidence, the drift
 * budget, the cooldown, and the per-layer auto thresholds.
 *
 * @module dsh-evolve/test/policy.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { matchesPattern, forbiddenHit, allowedHit, evaluateGate, autoEligible, layerThresholds } from '../src/host/guard/policy.ts'
import { createFakeLedger } from './helpers/fake-domain.ts'
import { createChangeSet } from '../src/host/proposal/changeset.ts'
import type { Hypothesis } from '../src/host/signals/taxonomy.ts'
import type { PosteriorRecord } from '../src/host/ledger/domain.ts'

/** One hypothesis. */
function hypothesis(kind: Hypothesis['kind'], targetId: string): Hypothesis {
  return {
    id: 'hyp_1', kind, layer: kind === 'preference' ? 'memory' : 'config', targetId,
    targetType: kind === 'prompt-tweak' ? 'prompt-section' : kind === 'preference' ? 'preference' : 'fewshot',
    summary: 's', expected: { metric: 'S1_TSR', direction: 'up', minDeltaPct: 5 }, falsifier: 'f', evidence: ['e'], confidence: 0.5,
  }
}

/** One posterior. */
function posterior(overrides: Partial<PosteriorRecord>): PosteriorRecord {
  return {
    key: 'prompt-tweak::system-prompt', changeType: 'prompt-tweak', targetId: 'system-prompt', layer: 'config',
    alpha: 1, beta: 1, meanDeltaPct: 0, m2: 0, n: 0, mean: 0.5, ci95: [0, 1], trend: 'flat',
    autoEligible: false, lastObservedAt: 0, lastUpdatedAt: 0, ...overrides,
  }
}

test('patterns support a trailing wildcard', () => {
  assert.equal(matchesPattern('@deepseek-ai/dsh-agent', '@deepseek-ai/*'), true)
  assert.equal(matchesPattern('preset-standard', 'preset-standard'), true)
  assert.equal(matchesPattern('preset-other', 'preset-standard'), false)
})

test('a forbidden target is rejected even under auto', () => {
  const { ledger } = createFakeLedger()
  const changeSet = createChangeSet(hypothesis('preset-change', 'preset-standard'), [{ targetType: 'preset', targetId: 'preset-standard', action: 'set', value: {} }], 1)
  const result = evaluateGate({ policy: ledger.readPolicy(), changeSet, posterior: undefined, evidence: ['e'], now: 10, ledger, mode: 'auto', appliedBy: 'auto' })
  assert.equal(result.ok, false)
  assert.ok(result.reason.includes('forbidden'))
})

test('a target type outside the allow list is rejected', () => {
  const { ledger } = createFakeLedger()
  // `preset` is the one legal target type the default policy does not allow.
  // A custom preset id avoids the forbidden-id check, so this exercises the
  // allow list specifically rather than the deny list.
  const presetHypothesis: Hypothesis = { ...hypothesis('preset-change', 'preset-custom'), targetType: 'preset', layer: 'config' }
  const changeSet = createChangeSet(presetHypothesis, [{ targetType: 'preset', targetId: 'preset-custom', action: 'set', value: { description: 'x' } }], 1)
  const result = evaluateGate({ policy: ledger.readPolicy(), changeSet, posterior: undefined, evidence: ['e'], now: 10, ledger, mode: 'confirm', appliedBy: 'user' })
  assert.equal(result.ok, false)
  assert.ok(result.reason.includes('not allowed'))
})

test('missing evidence is rejected when the policy requires it', () => {
  const { ledger } = createFakeLedger()
  const changeSet = createChangeSet(hypothesis('prompt-tweak', 'system-prompt'), [{ targetType: 'prompt-section', targetId: 'system-prompt', action: 'set', value: { text: 'x' } }], 1)
  const result = evaluateGate({ policy: ledger.readPolicy(), changeSet, posterior: undefined, evidence: [], now: 10, ledger, mode: 'confirm', appliedBy: 'user' })
  assert.equal(result.ok, false)
  assert.ok(result.reason.includes('no evidence'))
})

test('the drift budget blocks the sixth change in a window', async () => {
  const { ledger } = createFakeLedger()
  const policy = ledger.readPolicy()
  for (let index = 0; index < policy.maxChangesPerWindow; index += 1) {
    await ledger.appendJournal({
      id: `jrnl_${index}`, changeId: 'chg', targetType: 'prompt-section', targetId: 'system-prompt',
      op: { targetType: 'prompt-section', targetId: 'system-prompt', action: 'set', value: {} },
      before: undefined, after: {}, appliedAt: index + 1, appliedBy: 'user',
    })
  }
  assert.equal(ledger.budgetAvailable(100, policy.windowMs, policy.maxChangesPerWindow), false)
})

test('a target inside its cooldown is rejected', async () => {
  const { ledger } = createFakeLedger()
  await ledger.appendJournal({
    id: 'jrnl_1', changeId: 'chg', targetType: 'prompt-section', targetId: 'system-prompt',
    op: { targetType: 'prompt-section', targetId: 'system-prompt', action: 'set', value: {} },
    before: undefined, after: {}, appliedAt: 100, appliedBy: 'user',
  })
  assert.equal(ledger.cooldownActive('system-prompt', 200, 600_000), true)
  assert.equal(ledger.cooldownActive('system-prompt', 700_000, 600_000), false)
})

test('auto eligibility follows the per-layer thresholds', () => {
  const { ledger } = createFakeLedger()
  const policy = ledger.readPolicy()
  assert.deepEqual(layerThresholds(policy, 'config'), { minSamples: 5, mean: 0.6 })
  assert.deepEqual(layerThresholds(policy, 'capability'), { minSamples: 8, mean: 0.65 })
  const strong = posterior({ n: 10, mean: 0.8, ci95: [0.6, 0.95], autoEligible: true })
  assert.equal(autoEligible(policy, strong), true)
  const weak = posterior({ n: 2, mean: 0.8, ci95: [0.6, 0.95] })
  assert.equal(autoEligible(policy, weak), false)
  const memory = posterior({ layer: 'memory', n: 10, mean: 0.9, ci95: [0.7, 0.99] })
  assert.equal(autoEligible(policy, memory), false)
})

test('forbidden and allowed hits are reported per op', () => {
  const { ledger } = createFakeLedger()
  const policy = ledger.readPolicy()
  const changeSet = createChangeSet(hypothesis('prompt-tweak', 'system-prompt'), [{ targetType: 'prompt-section', targetId: 'system-prompt', action: 'set', value: {} }], 1)
  assert.equal(forbiddenHit(policy, changeSet), undefined)
  assert.equal(allowedHit(policy, changeSet), undefined)
})
