/**
 * Policy target-list repair: the pre-v2 `strategy` alias must become
 * `tool-strategy`, `skill` must be present, and an illegal value must never
 * silently pass the gate.
 *
 * @module dsh-evolve/test/policy-repair.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { POLICY_VERSION, TARGET_TYPES } from '../src/host/ledger/domain.ts'
import { evaluateGate } from '../src/host/guard/policy.ts'
import { createChangeSet } from '../src/host/proposal/changeset.ts'
import { createFakeLedger } from './helpers/fake-domain.ts'
import type { Hypothesis } from '../src/host/signals/taxonomy.ts'

/** One `tool-strategy` hypothesis. */
const STRATEGY_HYPOTHESIS: Hypothesis = {
  id: 'hyp_strategy',
  kind: 'tool-strategy',
  layer: 'capability',
  targetId: 'fs-read',
  targetType: 'tool-strategy',
  summary: '大文件先用 grep 定位再 read',
  expected: { metric: 'S3_TUQ', direction: 'up', minDeltaPct: 5 },
  falsifier: '若工具质量未提升则假设不成立',
  evidence: ['tool/result error fs-read::ENOENT x3'],
  confidence: 0.5,
}

test('the default policy allows only legal target types', () => {
  const { ledger } = createFakeLedger()
  const policy = ledger.readPolicy()
  for (const target of policy.allowedTargets) {
    assert.ok((TARGET_TYPES as readonly string[]).includes(target), `illegal target in default policy: ${target}`)
  }
  assert.ok(policy.allowedTargets.includes('tool-strategy'))
  assert.ok(policy.allowedTargets.includes('skill'))
  assert.equal(policy.allowedTargets.includes('strategy'), false)
  assert.equal(policy.policyVersion, POLICY_VERSION)
})

test('a tool-strategy change set passes the gate under the default policy', async () => {
  const { ledger } = createFakeLedger()
  const changeSet = createChangeSet(STRATEGY_HYPOTHESIS, [{ targetType: 'tool-strategy', targetId: 'fs-read', action: 'set', value: { toolName: 'fs-read' } }], 1)
  const result = evaluateGate({
    policy: ledger.readPolicy(),
    changeSet,
    posterior: undefined,
    evidence: STRATEGY_HYPOTHESIS.evidence,
    now: 10,
    ledger,
    mode: 'confirm',
    appliedBy: 'user',
  })
  assert.equal(result.ok, true, result.reason)
})

test('a stored policy with the strategy alias is repaired to tool-strategy + skill', async () => {
  const { ledger } = createFakeLedger()
  const legacy = {
    ...ledger.readPolicy(),
    allowedTargets: ['prompt-section', 'strategy', 'pitfall'],
    policyVersion: undefined,
  }
  await ledger.domain.global.set(legacy)

  const repair = await ledger.repairPolicy()
  assert.ok(repair !== undefined)
  assert.deepEqual(repair.remapped, [['strategy', 'tool-strategy']])
  assert.deepEqual(repair.added, ['skill'])

  const after = ledger.readPolicy()
  assert.ok(after.allowedTargets.includes('tool-strategy'))
  assert.ok(after.allowedTargets.includes('skill'))
  assert.equal(after.allowedTargets.includes('strategy'), false)
  assert.equal(after.policyVersion, POLICY_VERSION)

  // The repair is persisted, not just returned from memory.
  const stored = ledger.domain.global.get() as { policyVersion?: number; allowedTargets: string[] }
  assert.equal(stored.policyVersion, POLICY_VERSION)
  assert.ok(stored.allowedTargets.includes('tool-strategy'))
})

test('an illegal allowedTargets value is filtered out', async () => {
  const { ledger } = createFakeLedger()
  await ledger.domain.global.set({
    ...ledger.readPolicy(),
    allowedTargets: ['tool-strategy', 'bogus-target', 'skill'],
    policyVersion: POLICY_VERSION,
  })
  const policy = ledger.readPolicy()
  assert.equal(policy.allowedTargets.includes('bogus-target'), false)
  assert.ok(policy.allowedTargets.includes('tool-strategy'))
  assert.ok(policy.allowedTargets.includes('skill'))
})

test('a conforming policy is not rewritten', async () => {
  const { ledger } = createFakeLedger()
  const before = ledger.domain.global.get()
  assert.equal(await ledger.repairPolicy(), undefined)
  assert.equal(ledger.domain.global.get(), before)
})
