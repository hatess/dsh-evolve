/**
 * The `selfIterateMetrics` fold: pure, synchronous, and reference-stable for
 * events it ignores.
 *
 * @module dsh-evolve/test/projection.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { selfIterateMetricsProjection, inferTaskClass, looksLikeCorrection } from '../src/host/metrics/projection.ts'
import type { SelfIterateMetricsState } from '../src/host/metrics/projection.ts'

/** Build one session event. */
function event(type: string, data: unknown, seq = 1): never {
  return { type, seq, time: seq, data } as never
}

/** The initial state. */
function init(): SelfIterateMetricsState {
  return selfIterateMetricsProjection.init({ id: 's1' } as never, 0 as never)
}

test('an ignored event returns the same state reference', () => {
  const state = init()
  assert.equal(selfIterateMetricsProjection.apply(state, event('step/start', { turn: 1, step: 1 })), state)
})

test('a user message infers the task class and arms the first turn', () => {
  const state = selfIterateMetricsProjection.apply(init(), event('user/message', {
    id: 'm1',
    role: 'user',
    source: { kind: 'user' },
    content: [{ type: 'text', text: 'please fix this bug in the component' }],
  }))
  assert.equal(state.taskClass, 'code')
  assert.equal(state.awaitingFirstTurn, true)
})

test('a completed turn with no tool error counts as a first pass', () => {
  let state = selfIterateMetricsProjection.apply(init(), event('user/message', {
    id: 'm1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'hello' }],
  }))
  state = selfIterateMetricsProjection.apply(state, event('turn/end', { turn: 1, reason: { kind: 'completed' } }))
  assert.equal(state.turns, 1)
  assert.equal(state.completed, 1)
  assert.equal(state.firstPass, 1)
})

test('a tool error blocks the first pass and records the recurring key', () => {
  let state = selfIterateMetricsProjection.apply(init(), event('user/message', {
    id: 'm1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'hello' }],
  }))
  state = selfIterateMetricsProjection.apply(state, event('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'fs-read', arguments: '{}' }))
  state = selfIterateMetricsProjection.apply(state, event('tool/result', {
    turn: 1, step: 2,
    message: { role: 'tool', toolCallId: 'c1', source: { kind: 'tool', callId: 'c1' }, isError: true },
    error: { name: 'fs-read', code: 'ENOENT' },
  }))
  assert.equal(state.toolCalls, 1)
  assert.equal(state.toolErrors, 1)
  assert.equal(state.turnHadToolError, true)
  state = selfIterateMetricsProjection.apply(state, event('turn/end', { turn: 1, reason: { kind: 'completed' } }))
  assert.equal(state.firstPass, 0)
  // The same error again is a recurrence.
  state = selfIterateMetricsProjection.apply(state, event('tool/result', {
    turn: 1, step: 3,
    message: { role: 'tool', toolCallId: 'c2', source: { kind: 'tool', callId: 'c2' }, isError: true },
    error: { name: 'fs-read', code: 'ENOENT' },
  }))
  assert.equal(state.recurringErrors, 1)
})

test('assistant usage accrues and feedback counts by rating', () => {
  let state = selfIterateMetricsProjection.apply(init(), event('assistant/message', {
    turn: 1, step: 1, message: { role: 'assistant' }, stream: [], usage: { totalTokens: 1200 },
  }))
  assert.equal(state.tokens, 1200)
  state = selfIterateMetricsProjection.apply(state, event('feedback/message-put', {
    sessionId: 's1', item: { messageId: 'm1', rating: 'positive', version: 'v', createdAt: 1, updatedAt: 1 },
  }))
  state = selfIterateMetricsProjection.apply(state, event('feedback/message-put', {
    sessionId: 's1', item: { messageId: 'm2', rating: 'negative', version: 'v', createdAt: 1, updatedAt: 1 },
  }))
  assert.equal(state.feedbackPos, 1)
  assert.equal(state.feedbackNeg, 1)
})

test('a short correction after an answer counts once', () => {
  let state = selfIterateMetricsProjection.apply(init(), event('assistant/message', {
    turn: 1, step: 1, message: { role: 'assistant' }, stream: [],
  }, 5))
  state = selfIterateMetricsProjection.apply(state, event('user/message', {
    id: 'm2', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '不对，应该用另一个函数' }],
  }, 6))
  assert.equal(state.corrections, 1)
})

test('task-class and correction heuristics are stable', () => {
  assert.equal(inferTaskClass('请帮我写文档'), 'docs')
  assert.equal(inferTaskClass('search the web for sources'), 'research')
  assert.equal(inferTaskClass('部署到服务器'), 'ops')
  assert.equal(inferTaskClass('你好'), 'general')
  assert.equal(looksLikeCorrection('wrong, use the other one'), true)
  assert.equal(looksLikeCorrection('thanks'), false)
  assert.equal(looksLikeCorrection(''), false)
})

test('the wire view carries counts, task class, metrics, and SI', () => {
  const state = selfIterateMetricsProjection.apply(init(), event('turn/end', { turn: 1, reason: { kind: 'completed' } }))
  const view = selfIterateMetricsProjection.wire.view(state)
  assert.equal(view.counts.turns, 1)
  assert.equal(view.taskClass, 'general')
  assert.equal(typeof view.si, 'number')
  assert.equal(view.metrics.S1_TSR, 1)
})
