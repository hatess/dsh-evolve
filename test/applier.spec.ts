/**
 * The applier: gate → write → journal → outcome registration, and the
 * invariant that every application leaves both a journal entry and an outcome.
 *
 * @module dsh-evolve/test/applier.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { applyChangeSet } from '../src/host/apply/applier.ts'
import { createTargetRegistry } from '../src/host/apply/targets/index.ts'
import { createFakeLedger } from './helpers/fake-domain.ts'
import { resolveConfig } from '../src/host/config.ts'
import { createChangeSet } from '../src/host/proposal/changeset.ts'
import type { Hypothesis } from '../src/host/signals/taxonomy.ts'

/** One hypothesis. */
const HYPOTHESIS: Hypothesis = {
  id: 'hyp_1', kind: 'prompt-tweak', layer: 'config', targetId: 'system-prompt', targetType: 'prompt-section',
  summary: '调整提示词', expected: { metric: 'S1_TSR', direction: 'up', minDeltaPct: 5 }, falsifier: 'f', evidence: ['e'], confidence: 0.5,
}

/** A change set for the hypothesis. */
function changeSet() {
  return createChangeSet(HYPOTHESIS, [{ targetType: 'prompt-section', targetId: 'system-prompt', action: 'set', value: { text: '新的提示词' } }], 1)
}

/** An applier env over a fake ledger. */
function env() {
  const { ledger } = createFakeLedger()
  return {
    ledger,
    targets: createTargetRegistry(),
    config: resolveConfig(undefined),
    host: undefined,
    sessionId: 's1',
    taskClass: 'code',
    baseline: undefined,
    now: () => 100,
  }
}

test('a valid change writes a journal entry and registers an outcome', async () => {
  const context = env()
  const result = await applyChangeSet(context, changeSet(), { appliedBy: 'user', mode: 'confirm', evidence: ['e'], candidateId: undefined })
  assert.equal(result.ok, true)
  const journal = context.ledger.listJournal()
  assert.equal(journal.length, 1)
  assert.equal(journal[0].targetType, 'prompt-section')
  assert.deepEqual(journal[0].after, { text: '新的提示词' })
  assert.equal(journal[0].outcomeId, result.outcomeId)
  const outcomes = context.ledger.listOutcomes()
  assert.equal(outcomes.length, 1)
  assert.equal(outcomes[0].status, 'registered')
  assert.equal(outcomes[0].taskClass, 'code')
})

test('a forbidden target is refused before any write', async () => {
  const context = env()
  const forbidden = createChangeSet({ ...HYPOTHESIS, kind: 'preset-change', layer: 'config', targetId: 'preset-standard', targetType: 'preset' }, [{ targetType: 'preset', targetId: 'preset-standard', action: 'set', value: {} }], 1)
  const result = await applyChangeSet(context, forbidden, { appliedBy: 'auto', mode: 'auto', evidence: ['e'] })
  assert.equal(result.ok, false)
  assert.ok(result.error?.includes('forbidden'))
  assert.equal(context.ledger.listJournal().length, 0)
})

test('a change without evidence is refused', async () => {
  const context = env()
  const result = await applyChangeSet(context, changeSet(), { appliedBy: 'user', mode: 'confirm', evidence: [] })
  assert.equal(result.ok, false)
  assert.equal(context.ledger.listJournal().length, 0)
})

test('a domain-table target writes the normalised record', async () => {
  const context = env()
  const hypothesis: Hypothesis = { ...HYPOTHESIS, kind: 'fewshot-add', layer: 'capability', targetId: 'code', targetType: 'fewshot' }
  const change = createChangeSet(hypothesis, [{ targetType: 'fewshot', targetId: 'code', action: 'set', value: { taskClass: 'code', trigger: '先读测试', example: 'run the spec' } }], 1)
  const result = await applyChangeSet(context, change, { appliedBy: 'user', mode: 'confirm', evidence: ['e'] })
  assert.equal(result.ok, true)
  const record = context.ledger.domain.table('fewshots').get('code')
  assert.ok(record !== undefined)
  assert.equal((record as { taskClass: string }).taskClass, 'code')
})

test('the cooldown refuses a second application to the same target', async () => {
  const context = env()
  const first = await applyChangeSet(context, changeSet(), { appliedBy: 'user', mode: 'confirm', evidence: ['e'] })
  const second = await applyChangeSet(context, changeSet(), { appliedBy: 'user', mode: 'confirm', evidence: ['e'] })
  assert.equal(first.ok, true)
  assert.equal(second.ok, false)
  assert.ok(second.error?.includes('cooldown'))
  assert.equal(context.ledger.listJournal().length, 1)
})
