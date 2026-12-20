/**
 * The experience library: creation, scope-aware ranking, archiving, forgetting,
 * and rendering.
 *
 * @module dsh-evolve/test/memory.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { createExperience, searchExperiences, archiveLowPosterior, forgetExperience, renderExperience } from '../src/host/memory/experiences.ts'
import { createFakeLedger } from './helpers/fake-domain.ts'

test('an experience is created with a stable shape', () => {
  const entry = createExperience({ layer: 'memory', kind: 'preference', trigger: '回答先给结论', content: '先一句话结论', posteriorKey: 'preference::tone', posteriorMean: 0.8, now: 5 })
  assert.equal(entry.layer, 'memory')
  assert.equal(entry.archived, false)
  assert.equal(entry.createdAt, 5)
  assert.equal(entry.source, 'distilled')
})

test('search ranks by posterior mean, then by scope match', async () => {
  const { ledger } = createFakeLedger()
  await ledger.putExperience(createExperience({ layer: 'memory', kind: 'preference', scope: { taskClass: 'code' }, trigger: 'a', content: 'a', posteriorKey: 'k1', posteriorMean: 0.7 }))
  await ledger.putExperience(createExperience({ layer: 'memory', kind: 'preference', scope: { taskClass: 'docs' }, trigger: 'b', content: 'b', posteriorKey: 'k2', posteriorMean: 0.9 }))
  const hits = searchExperiences(ledger, { taskClass: 'code', limit: 5 })
  assert.equal(hits[0].trigger, 'b')
  assert.equal(hits.length, 2)
})

test('archived entries are hidden unless asked for', async () => {
  const { ledger } = createFakeLedger()
  const entry = createExperience({ layer: 'capability', kind: 'tool-strategy', trigger: 't', content: 'c', posteriorKey: 'k', posteriorMean: 0.9 })
  await ledger.putExperience({ ...entry, archived: true })
  assert.equal(searchExperiences(ledger, {}).length, 0)
  assert.equal(searchExperiences(ledger, { includeArchived: true }).length, 1)
})

test('archiving removes low-posterior entries and enforces the cap', async () => {
  const { ledger } = createFakeLedger()
  const policy = { ...ledger.readPolicy(), maxExperiences: 2 }
  for (const mean of [0.1, 0.2, 0.9, 0.95]) {
    await ledger.putExperience(createExperience({ layer: 'memory', kind: 'experience', trigger: `t${mean}`, content: 'c', posteriorKey: `k${mean}`, posteriorMean: mean }))
  }
  const archived = await archiveLowPosterior(ledger, policy)
  assert.ok(archived >= 2)
  assert.equal(ledger.listExperiences().filter(entry => !entry.archived).length, 2)
})

test('forgetting removes exactly one entry', async () => {
  const { ledger } = createFakeLedger()
  const entry = createExperience({ layer: 'memory', kind: 'experience', trigger: 't', content: 'c', posteriorKey: 'k', posteriorMean: 0.5 })
  await ledger.putExperience(entry)
  assert.equal(await forgetExperience(ledger, entry.id), true)
  assert.equal(await forgetExperience(ledger, entry.id), false)
})

test('rendering names the layer and scope', () => {
  const entry = createExperience({ layer: 'capability', kind: 'tool-strategy', scope: { taskClass: 'code' }, trigger: '大文件先 grep', content: '先定位再读', posteriorKey: 'k', posteriorMean: 0.8 })
  const text = renderExperience(entry)
  assert.ok(text.includes('capability'))
  assert.ok(text.includes('code'))
  assert.ok(text.includes('先定位再读'))
})
