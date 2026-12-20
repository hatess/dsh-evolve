/**
 * The four modes: `off` neither proposes nor applies, `dry-run` designs and
 * previews but never writes, `confirm` waits for approval, `auto` needs a
 * qualifying posterior.
 *
 * @module dsh-evolve/test/modes.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { createFakeLedger } from './helpers/fake-domain.ts'
import { createTargetRegistry } from '../src/host/apply/targets/index.ts'
import { resolveConfig } from '../src/host/config.ts'
import { approveCandidate, propose } from '../src/host/loop.ts'
import { computeMetrics } from '../src/host/metrics/definitions.ts'
import type { Counts, Mode } from '../src/host/ledger/domain.ts'
import type { MetricWindow } from '../src/host/metrics/aggregator.ts'
import type { SelfIterateMetricsState } from '../src/host/metrics/projection.ts'
import type { Runtime } from '../src/host/runtime.ts'

/** Counts that fire the S5_CD rule (2 corrections over 4 turns = 0.5). */
const COUNTS: Counts = {
  turns: 4, completed: 3, firstPass: 2, toolCalls: 4, toolErrors: 0, recurringErrors: 0,
  corrections: 2, feedbackPos: 1, feedbackNeg: 0, tokens: 1000,
}

/** A fake runtime whose policy mode can be switched between steps. */
function makeRuntime() {
  const { ledger } = createFakeLedger()
  const state: SelfIterateMetricsState = {
    ...COUNTS,
    taskClass: 'code',
    awaitingFirstTurn: false,
    turnHadToolError: false,
    lastAssistantSeq: null,
    errorSeen: {},
    pendingCalls: {},
  }
  const window: MetricWindow = { sessionId: 's1', taskClass: 'code', counts: COUNTS, metrics: computeMetrics(COUNTS), si: 0.3 }
  const runtime = {
    ctx: {
      get: () => undefined,
      inject: (_names: string[], callback: (scope: unknown) => void) => callback({}),
      effect: (fn: () => unknown) => fn(),
      on: () => () => {},
    },
    config: resolveConfig(undefined),
    ledger,
    targets: createTargetRegistry(),
    projection: undefined,
    now: () => 1000,
    sessionOf: () => undefined,
    stateOf: () => state,
    windowOf: () => window,
    windows: () => [window],
    taskClassOf: () => 'code',
    knownTools: () => new Set(['bash', 'web_search']),
  } as unknown as Runtime
  return {
    runtime,
    ledger,
    async setMode(mode: Mode) {
      await ledger.writePolicy({ ...ledger.readPolicy(), mode })
    },
  }
}

test('dry-run refuses to apply and writes nothing', async () => {
  const { runtime, ledger, setMode } = makeRuntime()
  await setMode('dry-run')
  const candidates = await propose(runtime, 's1')
  assert.ok(candidates.length > 0, 'dry-run must still design candidates')
  const journalBefore = ledger.listJournal().length
  const outcomesBefore = ledger.listOutcomes().length

  const result = await approveCandidate(runtime, candidates[0]!.id, 'user')
  assert.equal(result.ok, false)
  assert.ok(result.error?.includes('dry-run'), result.error)
  assert.equal(ledger.listJournal().length, journalBefore)
  assert.equal(ledger.listOutcomes().length, outcomesBefore)
  assert.equal(ledger.getCandidate(candidates[0]!.id)?.status, 'awaiting_review')
})

test('off proposes nothing and writes nothing', async () => {
  const { runtime, ledger, setMode } = makeRuntime()
  await setMode('off')
  const changesBefore = ledger.listChanges().length
  const candidates = await propose(runtime, 's1')
  assert.deepEqual(candidates, [])
  assert.equal(ledger.listChanges().length, changesBefore)
})

test('dry-run still proposes candidates', async () => {
  const { runtime, ledger, setMode } = makeRuntime()
  await setMode('dry-run')
  const candidates = await propose(runtime, 's1')
  assert.ok(candidates.length > 0)
  assert.ok(ledger.listChanges().length > 0)
})

test('confirm still applies', async () => {
  const { runtime, ledger, setMode } = makeRuntime()
  await setMode('confirm')
  const candidates = await propose(runtime, 's1')
  assert.ok(candidates.length > 0)
  const result = await approveCandidate(runtime, candidates[0]!.id, 'user')
  assert.equal(result.ok, true, result.error)
  assert.equal(ledger.listJournal().length, 1)
  assert.equal(ledger.listOutcomes().length, 1)
})

test('off refuses to apply a candidate created before the switch', async () => {
  const { runtime, ledger, setMode } = makeRuntime()
  await setMode('confirm')
  const candidates = await propose(runtime, 's1')
  assert.ok(candidates.length > 0)
  await setMode('off')
  const result = await approveCandidate(runtime, candidates[0]!.id, 'user')
  assert.equal(result.ok, false)
  assert.ok(result.error?.includes('off'), result.error)
  assert.equal(ledger.listJournal().length, 0)
})
