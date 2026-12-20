/**
 * Outcome measurement: improved / worsened / neutral, plus the expired and
 * confounded paths.
 *
 * @module dsh-evolve/test/outcomes.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { measureOutcome, verdictOf } from '../src/host/outcomes/measuring.ts'
import { advanceOutcomes, registerOutcome } from '../src/host/outcomes/observer.ts'
import { createFakeLedger } from './helpers/fake-domain.ts'
import { createChangeSet } from '../src/host/proposal/changeset.ts'
import type { Hypothesis } from '../src/host/signals/taxonomy.ts'
import type { OutcomeRecord } from '../src/host/ledger/domain.ts'
import type { MetricWindow } from '../src/host/metrics/aggregator.ts'
import { computeMetrics } from '../src/host/metrics/definitions.ts'

/** One hypothesis. */
const HYPOTHESIS: Hypothesis = {
  id: 'hyp_1', kind: 'prompt-tweak', layer: 'config', targetId: 'system-prompt', targetType: 'prompt-section',
  summary: 's', expected: { metric: 'S1_TSR', direction: 'up', minDeltaPct: 5 }, falsifier: 'f', evidence: ['e'], confidence: 0.5,
}

/** One outcome. */
function outcome(overrides: Partial<OutcomeRecord> = {}): OutcomeRecord {
  return {
    id: 'outc_1', changeId: 'chg_1', hypothesisId: 'hyp_1', changeType: 'prompt-tweak', targetId: 'system-prompt',
    layer: 'config', taskClass: 'code',
    baselineWindow: { startSeq: 0, endSeq: 3, metrics: { S1_TSR: 0.4 }, si: 0.4 },
    treatmentWindow: { startSeq: 3, endSeq: 3 }, status: 'registered', registeredAt: 1,
    expectedMetric: 'S1_TSR', expectedDirection: 'up', expectedMinDeltaPct: 5,
    ...overrides,
  }
}

/** One window. */
function windowOf(overrides: Partial<MetricWindow> = {}): MetricWindow {
  const counts = { turns: 4, completed: 3, firstPass: 2, toolCalls: 4, toolErrors: 0, recurringErrors: 0, corrections: 0, feedbackPos: 3, feedbackNeg: 0, tokens: 1000 }
  return { sessionId: 's1', taskClass: 'code', counts, metrics: computeMetrics(counts), si: 0.6, ...overrides }
}

test('verdicts follow the neutral band', () => {
  assert.equal(verdictOf(5), 'improved')
  assert.equal(verdictOf(-5), 'worsened')
  assert.equal(verdictOf(1), 'neutral')
})

test('an improving window measures as improved', () => {
  const result = measureOutcome({ outcome: outcome(), currentWindow: windowOf(), otherChangeIds: [], prior: { alpha: 1, beta: 1 } })
  assert.equal(result.status, 'measured')
  assert.equal(result.result?.verdict, 'improved')
  assert.ok(result.result!.deltaPct > 0)
  assert.ok(result.result!.significance > 0.5)
})

test('a worsening window measures as worsened', () => {
  const result = measureOutcome({ outcome: outcome({ baselineWindow: { startSeq: 0, endSeq: 3, metrics: { S1_TSR: 0.9 }, si: 0.9 } }), currentWindow: windowOf(), otherChangeIds: [], prior: { alpha: 1, beta: 1 } })
  assert.equal(result.result?.verdict, 'worsened')
  assert.ok(result.result!.significance < 0.5)
})

test('a down metric measures an improvement on a negative delta', () => {
  const base = windowOf()
  const result = measureOutcome({
    outcome: outcome({
      expectedMetric: 'S5_CD',
      expectedDirection: 'down',
      baselineWindow: { startSeq: 0, endSeq: 3, metrics: { S5_CD: 0.5 }, si: 0.4 },
    }),
    currentWindow: { ...base, metrics: { ...base.metrics, S5_CD: 0.2 } },
    otherChangeIds: [],
    prior: { alpha: 1, beta: 1 },
  })
  assert.equal(result.result?.metric, 'S5_CD')
  assert.equal(result.result?.verdict, 'improved')
  assert.ok(result.result!.deltaPct < 0)
})

test('a legacy outcome without expectedMetric expires instead of guessing', () => {
  const legacy = outcome({ expectedMetric: undefined, expectedDirection: undefined })
  const result = measureOutcome({ outcome: legacy, currentWindow: windowOf(), otherChangeIds: [], prior: { alpha: 1, beta: 1 } })
  assert.equal(result.status, 'expired')
})

test('a window with another change is confounded', () => {
  const result = measureOutcome({ outcome: outcome(), currentWindow: windowOf(), otherChangeIds: ['chg_2'], prior: { alpha: 1, beta: 1 } })
  assert.equal(result.status, 'confounded')
  assert.deepEqual(result.confoundedBy, ['chg_2'])
})

test('a missing window expires the observation', () => {
  const result = measureOutcome({ outcome: outcome(), currentWindow: undefined, otherChangeIds: [], prior: { alpha: 1, beta: 1 } })
  assert.equal(result.status, 'expired')
})

test('advanceOutcomes settles every open observation', async () => {
  const { ledger } = createFakeLedger()
  const change = createChangeSet(HYPOTHESIS, [{ targetType: 'prompt-section', targetId: 'system-prompt', action: 'set', value: {} }], 1)
  const record = registerOutcome(ledger, change, windowOf(), 'code', 1)
  await ledger.putOutcome(record)
  const settled = advanceOutcomes(ledger, [windowOf()], 2)
  assert.equal(settled.length, 1)
  assert.equal(settled[0].status, 'measured')
  assert.ok(settled[0].measuredAt !== undefined)
})
