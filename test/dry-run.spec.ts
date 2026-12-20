/**
 * Regression: `dryRunCandidate` must bind the target env before calling
 * `target.read(op)`, exactly like the applier's `before` snapshot. Without it
 * every adapter throws `target env is not bound` and the panel shows a red
 * error instead of a preview.
 *
 * @module dsh-evolve/test/dry-run.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { createFakeLedger } from './helpers/fake-domain.ts'
import { createTargetRegistry } from '../src/host/apply/targets/index.ts'
import { resolveConfig } from '../src/host/config.ts'
import { designChangeSet } from '../src/host/proposal/designer.ts'
import { dryRunCandidate } from '../src/host/loop.ts'
import type { Runtime } from '../src/host/runtime.ts'
import type { Hypothesis } from '../src/host/signals/taxonomy.ts'

/** A minimal runtime over a fake ledger. */
function makeRuntime() {
  const { ledger } = createFakeLedger()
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
    stateOf: () => undefined,
    windowOf: () => undefined,
    windows: () => [],
    taskClassOf: () => 'general',
    knownTools: () => new Set(['bash', 'web_search']),
  } as unknown as Runtime
  return { runtime, ledger }
}

/** Store a candidate and its change set, the way `propose` does. */
async function seed(ledger: ReturnType<typeof createFakeLedger>['ledger'], hypothesis: Hypothesis, id: string) {
  const changeSet = designChangeSet(hypothesis, 1, undefined, { knownTools: new Set(['bash', 'web_search']) })
  assert.ok(changeSet !== undefined, 'expected a change set')
  const candidate = {
    id,
    hypothesisId: hypothesis.id,
    kind: hypothesis.kind,
    layer: changeSet.layer,
    targetId: changeSet.targetId,
    targetType: changeSet.ops[0]?.targetType ?? hypothesis.targetType,
    summary: hypothesis.summary,
    expected: hypothesis.expected,
    falsifier: hypothesis.falsifier,
    evidence: hypothesis.evidence,
    status: 'awaiting_review' as const,
    changeId: changeSet.id,
    createdAt: 1,
    updatedAt: 1,
  }
  await ledger.putChange({ ...changeSet, candidateId: id, status: 'awaiting_review' })
  await ledger.putCandidate(candidate)
  return { changeSet, candidate }
}

test('a prompt-section dry run does not throw and renders the diff', async () => {
  const { runtime, ledger } = makeRuntime()
  await seed(ledger, {
    id: 'hyp_1',
    kind: 'tool-strategy',
    layer: 'capability',
    targetId: 'token-budget',
    targetType: 'tool-strategy',
    summary: '降低单位成果成本',
    expected: { metric: 'S7_CPO', direction: 'down', minDeltaPct: 10 },
    falsifier: '若成本未下降则假设不成立',
    evidence: ['assistant/message usage 20000 tokens / 3 turns'],
    confidence: 0.5,
  }, 'cand_1')

  const result = await dryRunCandidate(runtime, 'cand_1')
  assert.equal(result.ok, true, result.error)
  assert.ok(result.output !== undefined && result.output.length > 0)
  assert.ok(result.output.includes('prompt-section/cost-discipline'), result.output)
})

test('a fewshot dry run does not throw and renders the diff', async () => {
  const { runtime, ledger } = makeRuntime()
  await seed(ledger, {
    id: 'hyp_2',
    kind: 'fewshot-add',
    layer: 'capability',
    targetId: 'code',
    targetType: 'fewshot',
    summary: '补充代码类范例',
    expected: { metric: 'S2_FPR', direction: 'up', minDeltaPct: 5 },
    falsifier: '若一次通过率未提升则假设不成立',
    evidence: ['turn/end first-pass 2/4'],
    confidence: 0.5,
  }, 'cand_2')

  const result = await dryRunCandidate(runtime, 'cand_2')
  assert.equal(result.ok, true, result.error)
  assert.ok(result.output !== undefined && result.output.length > 0)
  assert.ok(result.output.includes('fewshot/code'), result.output)
})

test('a dry run marks the candidate dry_ran and stores the output', async () => {
  const { runtime, ledger } = makeRuntime()
  await seed(ledger, {
    id: 'hyp_3',
    kind: 'prompt-tweak',
    layer: 'config',
    targetId: 'system-prompt',
    targetType: 'prompt-section',
    summary: '降低纠正密度',
    expected: { metric: 'S5_CD', direction: 'down', minDeltaPct: 10 },
    falsifier: '若纠正密度未下降则假设不成立',
    evidence: ['user/message correction ×2'],
    confidence: 0.5,
  }, 'cand_3')

  const result = await dryRunCandidate(runtime, 'cand_3')
  assert.equal(result.ok, true, result.error)
  const stored = ledger.getCandidate('cand_3')
  assert.ok(stored !== undefined)
  assert.equal(stored.status, 'dry_ran')
  assert.equal(stored.dryRunOutput, result.output)
})

test('an unknown candidate returns a failure instead of throwing', async () => {
  const { runtime } = makeRuntime()
  const result = await dryRunCandidate(runtime, 'cand_missing')
  assert.equal(result.ok, false)
  assert.ok(result.error !== undefined && result.error.includes('cand_missing'))
})
