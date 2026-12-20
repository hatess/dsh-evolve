/**
 * Regression for the two acceptance defects:
 *   1. every generated instruction must pass its own `isActionable` guard,
 *      including the `experience` fallback;
 *   2. config-layer `prompt-section` / `tool-description` changes must reach the
 *      prompt, and a rollback must remove them again.
 *
 * @module dsh-evolve/test/prompt-render.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { createFakeLedger } from './helpers/fake-domain.ts'
import { createTargetRegistry } from '../src/host/apply/targets/index.ts'
import { applyChangeSet } from '../src/host/apply/applier.ts'
import { rollbackJournal } from '../src/host/apply/rollback.ts'
import { resolveConfig } from '../src/host/config.ts'
import { HYPOTHESIS_KINDS, METRIC_KEYS } from '../src/host/ledger/domain.ts'
import { designChangeSet } from '../src/host/proposal/designer.ts'
import { instructionFor, isActionable } from '../src/host/proposal/instructions.ts'
import { renderCapability, renderJournalRules } from '../src/host/surface/prompt.ts'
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

/** One hypothesis. */
function hypothesis(overrides: Partial<Hypothesis> = {}): Hypothesis {
  return {
    id: 'hyp_1',
    kind: 'prompt-tweak',
    layer: 'config',
    targetId: 'system-prompt',
    targetType: 'prompt-section',
    summary: '调整提示词',
    expected: { metric: 'S5_CD', direction: 'down', minDeltaPct: 10 },
    falsifier: '若纠正密度未下降则假设不成立',
    evidence: ['user/message correction ×2'],
    confidence: 0.5,
    ...overrides,
  }
}

/** Apply one hypothesis and return the change set. */
async function apply(hypothesisValue: Hypothesis) {
  const { runtime, ledger } = makeRuntime()
  const changeSet = designChangeSet(hypothesisValue, 1)
  assert.ok(changeSet !== undefined, 'expected a change set')
  const result = await applyChangeSet(
    { ledger, targets: runtime.targets, config: runtime.config, host: undefined, sessionId: 's1', taskClass: 'code', baseline: undefined, now: () => 100 },
    changeSet,
    { appliedBy: 'user', mode: 'confirm', evidence: hypothesisValue.evidence },
  )
  assert.equal(result.ok, true, result.error)
  return { runtime, ledger, changeSet }
}

test('the experience fallback passes its own actionability guard', () => {
  const instruction = instructionFor('experience', 'S1_TSR', 'positive-feedback')
  assert.ok(instruction !== undefined)
  assert.equal(instruction.actionable, true, instruction.text)
  assert.ok(isActionable(instruction.text))
  const changeSet = designChangeSet(hypothesis({ kind: 'experience', layer: 'memory', targetId: 'positive-feedback', targetType: 'experience', expected: { metric: 'S1_TSR', direction: 'up', minDeltaPct: 5 } }), 1)
  assert.ok(changeSet !== undefined, 'designChangeSet must not drop the candidate')
})

test('every kind × metric instruction is actionable', () => {
  for (const kind of HYPOTHESIS_KINDS) {
    for (const metric of METRIC_KEYS) {
      const instruction = instructionFor(kind, metric, 'target')
      assert.ok(instruction !== undefined, `no instruction for ${kind}/${metric}`)
      assert.equal(instruction.actionable, true, `not actionable: ${kind}/${metric}: ${instruction.text}`)
    }
  }
})

test('an applied prompt-section change reaches the prompt', async () => {
  const { runtime, ledger, changeSet } = await apply(hypothesis())
  const text = (changeSet.ops[0]?.value as { text: string }).text
  const rendered = renderCapability(runtime)
  assert.ok(rendered.includes(text), `rendered output does not contain the rule:\n${rendered}`)
  assert.equal(ledger.listJournal().length, 1)
})

test('a rolled-back prompt-section change stops rendering', async () => {
  const { runtime, ledger, changeSet } = await apply(hypothesis())
  const text = (changeSet.ops[0]?.value as { text: string }).text
  assert.ok(renderCapability(runtime).includes(text))
  const journalId = ledger.listJournal()[0]?.id
  assert.ok(journalId !== undefined)
  const rolled = await rollbackJournal({ ledger, targets: runtime.targets, config: runtime.config, host: undefined, now: () => 200 }, journalId)
  assert.equal(rolled.ok, true, rolled.error)
  assert.equal(renderCapability(runtime).includes(text), false)
})

test('an applied tool-description change reaches the prompt without a registry write', async () => {
  const { runtime } = await apply(hypothesis({
    kind: 'tool-description',
    targetId: 'web_search',
    targetType: 'tool-description',
    expected: { metric: 'S3_TUQ', direction: 'up', minDeltaPct: 5 },
  }))
  const rendered = renderCapability(runtime)
  assert.ok(rendered.includes('工具 web_search'), `rendered output does not contain the description:\n${rendered}`)
  // Rendering must not touch the tool registry, so it cannot throw a duplicate
  // registration error.
  assert.doesNotThrow(() => renderCapability(runtime))
})

test('the existing strategy rendering still works and is not duplicated', async () => {
  const { runtime, ledger } = makeRuntime()
  await ledger.putStrategy({
    id: 'strategy_1',
    taskClass: 'code',
    toolName: 'bash',
    whenToUse: '跑测试',
    whenNotToUse: '只读文件',
    posteriorKey: 'tool-strategy::bash',
    enabled: true,
  })
  const rendered = renderCapability(runtime)
  assert.ok(rendered.includes('工具策略 bash'))
  assert.equal(rendered.split('工具策略 bash').length - 1, 1)
})

test('a virtual token-budget target writes a prompt-section value with text', async () => {
  const { runtime, ledger } = makeRuntime()
  const changeSet = designChangeSet(hypothesis({
    kind: 'tool-strategy',
    layer: 'capability',
    targetId: 'token-budget',
    targetType: 'tool-strategy',
    expected: { metric: 'S7_CPO', direction: 'down', minDeltaPct: 10 },
  }), 1, undefined, { knownTools: new Set(['bash', 'web_search']) })
  assert.ok(changeSet !== undefined)
  assert.equal(changeSet.ops[0]?.targetType, 'prompt-section')
  assert.equal(changeSet.ops[0]?.targetId, 'cost-discipline')
  const value = changeSet.ops[0]?.value as { text?: unknown; whenToUse?: unknown }
  assert.equal(typeof value.text, 'string')
  assert.ok((value.text as string).length > 0)
  assert.equal(value.whenToUse, undefined)

  const applied = await applyChangeSet(
    { ledger, targets: runtime.targets, config: runtime.config, host: undefined, sessionId: 's1', taskClass: 'code', baseline: undefined, now: () => 100 },
    changeSet,
    { appliedBy: 'user', mode: 'confirm', evidence: ['e'] },
  )
  assert.equal(applied.ok, true, applied.error)
  const rendered = renderJournalRules(runtime)
  assert.ok(rendered.includes(value.text as string), `rendered rules do not contain the instruction:\n${rendered}`)
})

test('a real tool target keeps the strategy shape', () => {
  const changeSet = designChangeSet(hypothesis({
    kind: 'tool-strategy',
    layer: 'capability',
    targetId: 'bash',
    targetType: 'tool-strategy',
    expected: { metric: 'S3_TUQ', direction: 'up', minDeltaPct: 5 },
  }), 1, undefined, { knownTools: new Set(['bash', 'web_search']) })
  assert.ok(changeSet !== undefined)
  assert.equal(changeSet.ops[0]?.targetType, 'tool-strategy')
  const value = changeSet.ops[0]?.value as { text?: unknown; whenToUse?: unknown }
  assert.equal(typeof value.whenToUse, 'string')
  assert.equal(value.text, undefined)
})

test('a legacy prompt-section record with whenToUse still renders', async () => {
  const { runtime, ledger } = makeRuntime()
  await ledger.appendJournal({
    id: 'jrnl_legacy',
    changeId: 'chg_legacy',
    targetType: 'prompt-section',
    targetId: 'cost-discipline',
    op: { targetType: 'prompt-section', targetId: 'cost-discipline', action: 'set', value: { whenToUse: '先判断能不能直接回答；能直接回答就不要调用工具。' } },
    before: undefined,
    after: { whenToUse: '先判断能不能直接回答；能直接回答就不要调用工具。' },
    appliedAt: 1,
    appliedBy: 'user',
  })
  const rendered = renderJournalRules(runtime)
  assert.ok(rendered.includes('先判断能不能直接回答'), `legacy record did not render:\n${rendered}`)
})
