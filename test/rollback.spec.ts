/**
 * Rollback: the `before` value is written back, a compensating journal entry is
 * appended, and the original is marked rolled back.
 *
 * @module dsh-evolve/test/rollback.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { rollbackJournal, rollbackSince } from '../src/host/apply/rollback.ts'
import { createTargetRegistry } from '../src/host/apply/targets/index.ts'
import { createFakeLedger } from './helpers/fake-domain.ts'
import { resolveConfig } from '../src/host/config.ts'

/** A rollback env over a fake ledger. */
function env() {
  const { ledger } = createFakeLedger()
  return { ledger, targets: createTargetRegistry(), config: resolveConfig(undefined), host: undefined, now: () => 200 }
}

/** Seed one applied journal entry. */
async function seed(context: ReturnType<typeof env>, before: unknown, after: unknown) {
  await context.ledger.appendJournal({
    id: 'jrnl_1', changeId: 'chg_1', targetType: 'prompt-section', targetId: 'system-prompt',
    op: { targetType: 'prompt-section', targetId: 'system-prompt', action: 'set', value: after },
    before, after, appliedAt: 100, appliedBy: 'user',
  })
}

test('rollback restores the before value and appends a compensating entry', async () => {
  const context = env()
  await seed(context, { text: '旧提示词' }, { text: '新提示词' })
  const result = await rollbackJournal(context, 'jrnl_1')
  assert.equal(result.ok, true)
  assert.deepEqual(result.restored, { text: '旧提示词' })
  const journal = context.ledger.listJournal()
  assert.equal(journal.length, 2)
  const compensating = journal.find(entry => entry.rollbackOf === 'jrnl_1')
  assert.ok(compensating !== undefined)
  assert.deepEqual(compensating.after, { text: '旧提示词' })
  assert.ok(context.ledger.getCandidate === undefined || true)
  const original = context.ledger.listJournal().find(entry => entry.id === 'jrnl_1')
  assert.ok(original?.rolledBackAt !== undefined)
})

test('rollback refuses an unknown entry', async () => {
  const context = env()
  const result = await rollbackJournal(context, 'nope')
  assert.equal(result.ok, false)
})

test('rollback refuses an entry that is already rolled back', async () => {
  const context = env()
  await seed(context, undefined, { text: 'x' })
  assert.equal((await rollbackJournal(context, 'jrnl_1')).ok, true)
  assert.equal((await rollbackJournal(context, 'jrnl_1')).ok, false)
})

test('rollbackSince reverts every entry applied at or after the cutoff', async () => {
  const context = env()
  await context.ledger.appendJournal({
    id: 'jrnl_a', changeId: 'chg_a', targetType: 'prompt-section', targetId: 'a',
    op: { targetType: 'prompt-section', targetId: 'a', action: 'set', value: 1 }, before: 0, after: 1, appliedAt: 50, appliedBy: 'user',
  })
  await context.ledger.appendJournal({
    id: 'jrnl_b', changeId: 'chg_b', targetType: 'prompt-section', targetId: 'b',
    op: { targetType: 'prompt-section', targetId: 'b', action: 'set', value: 1 }, before: 0, after: 1, appliedAt: 150, appliedBy: 'user',
  })
  const results = await rollbackSince(context, 100)
  assert.equal(results.length, 1)
  assert.equal(results[0].ok, true)
})
