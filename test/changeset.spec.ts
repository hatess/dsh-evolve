/**
 * Change sets: the hash is stable and independent of key order, and invalid
 * ops are rejected before the applier runs.
 *
 * @module dsh-evolve/test/changeset.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { changeSetHash, createChangeSet, validateChangeSet } from '../src/host/proposal/changeset.ts'
import type { ChangeSet } from '../src/host/proposal/changeset.ts'
import type { Hypothesis } from '../src/host/signals/taxonomy.ts'

/** One hypothesis. */
const HYPOTHESIS: Hypothesis = {
  id: 'hyp_1',
  kind: 'prompt-tweak',
  layer: 'config',
  targetId: 'system-prompt',
  targetType: 'prompt-section',
  summary: '调整提示词以提升任务成功率',
  expected: { metric: 'S1_TSR', direction: 'up', minDeltaPct: 5 },
  falsifier: '若任务成功率未提升则假设不成立',
  evidence: ['turn/end completed 1/3'],
  confidence: 0.5,
}

test('the hash is stable across calls', () => {
  const ops = [{ targetType: 'prompt-section' as const, targetId: 'system-prompt', action: 'set' as const, value: { text: 'a' } }]
  assert.equal(changeSetHash({ changeType: 'prompt-tweak', targetId: 'system-prompt', ops }), changeSetHash({ changeType: 'prompt-tweak', targetId: 'system-prompt', ops }))
})

test('the hash ignores object key order', () => {
  const left = [{ targetType: 'fewshot' as const, targetId: 'code', action: 'set' as const, value: { a: 1, b: 2 } }]
  const right = [{ targetType: 'fewshot' as const, targetId: 'code', action: 'set' as const, value: { b: 2, a: 1 } }]
  assert.equal(changeSetHash({ changeType: 'fewshot-add', targetId: 'code', ops: left }), changeSetHash({ changeType: 'fewshot-add', targetId: 'code', ops: right }))
})

test('a valid change set passes validation', () => {
  const changeSet = createChangeSet(HYPOTHESIS, [{ targetType: 'prompt-section', targetId: 'system-prompt', action: 'set', value: { text: 'x' } }], 1)
  assert.deepEqual(validateChangeSet(changeSet), [])
})

test('an empty op list is rejected', () => {
  const changeSet: ChangeSet = { ...createChangeSet(HYPOTHESIS, [], 1), changeSetHash: changeSetHash({ changeType: 'prompt-tweak', targetId: 'system-prompt', ops: [] }) }
  assert.ok(validateChangeSet(changeSet).some(problem => problem.includes('no ops')))
})

test('a layer mismatch is rejected', () => {
  const changeSet = createChangeSet(HYPOTHESIS, [{ targetType: 'preference', targetId: 'tone', action: 'set', value: { value: 'x' } }], 1)
  assert.ok(validateChangeSet(changeSet).some(problem => problem.includes('belongs to layer')))
})

test('a tampered hash is rejected', () => {
  const changeSet = { ...createChangeSet(HYPOTHESIS, [{ targetType: 'prompt-section' as const, targetId: 'system-prompt', action: 'set' as const, value: { text: 'x' } }], 1), changeSetHash: 'deadbeef' }
  assert.ok(validateChangeSet(changeSet).some(problem => problem.includes('mismatch')))
})
