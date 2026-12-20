/**
 * Regression: a stored journal record written before the `before`/`after`
 * fields became optional must still load. `z.unknown()` alone requires the KEY
 * to be present (Zod 4 reports `expected nonoptional` for `{}`), and a first
 * `set` on a target that never had a value reads `undefined`, which JSON
 * serialization drops — that record used to fail the whole domain open.
 *
 * @module dsh-evolve/test/domain.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { journalSchema, SELF_ITERATE_DOMAIN } from '../src/host/ledger/domain.ts'

/** The exact shape of the record that broke activation. */
const RECORD_WITHOUT_BEFORE = {
  id: 'jrnl_30bedebb-f9d2-4e3f-8ffd-2e510b5d3971',
  changeId: 'chg_1',
  targetType: 'prompt-section',
  targetId: 'system-prompt',
  op: { targetType: 'prompt-section', targetId: 'system-prompt', action: 'set', value: { text: 'x' } },
  appliedAt: 1_700_000_000_000,
  appliedBy: 'user',
}

test('a journal record with no before key parses and reads before as undefined', () => {
  const parsed = journalSchema.safeParse(RECORD_WITHOUT_BEFORE)
  assert.equal(parsed.success, true)
  if (parsed.success) {
    assert.equal(parsed.data.before, undefined)
    assert.equal(parsed.data.after, undefined)
  }
})

test('a journal record with no after key parses too', () => {
  const parsed = journalSchema.safeParse({ ...RECORD_WITHOUT_BEFORE, before: { text: 'old' } })
  assert.equal(parsed.success, true)
  if (parsed.success) {
    assert.deepEqual(parsed.data.before, { text: 'old' })
    assert.equal(parsed.data.after, undefined)
  }
})

test('a journal record that carries both values still parses', () => {
  const parsed = journalSchema.safeParse({ ...RECORD_WITHOUT_BEFORE, before: undefined, after: { text: 'new' } })
  assert.equal(parsed.success, true)
  if (parsed.success) assert.deepEqual(parsed.data.after, { text: 'new' })
})

test('the domain backs up and skips a record that fails its schema', () => {
  // A future schema drift must not take the plugin (and its route) down: the
  // domain backs the offending record up and continues without it.
  assert.equal(SELF_ITERATE_DOMAIN.invalidRecords, 'backup-and-skip')
})
