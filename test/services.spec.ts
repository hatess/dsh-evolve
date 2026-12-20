/**
 * Regression: `sessions` and `tools` must be in the plugin's `inject` list.
 * Cordis only resolves `ctx.get(name)` for a name in the fiber's inject list
 * (`locate()` in `cordis/lib/index.js`), so without them `runtime.windows()`
 * silently returns `[]` and the panel shows an all-zero dashboard.
 *
 * @module dsh-evolve/test/services.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { inject } from '../src/host/index.ts'
import { createRuntime } from '../src/host/runtime.ts'
import { createFakeLedger } from './helpers/fake-domain.ts'
import { createTargetRegistry } from '../src/host/apply/targets/index.ts'
import { resolveConfig } from '../src/host/config.ts'
import type { SelfIterateMetricsState } from '../src/host/metrics/projection.ts'

/** The projection state a session reports. */
const STATE: SelfIterateMetricsState = {
  turns: 4, completed: 3, firstPass: 2, toolCalls: 4, toolErrors: 0, recurringErrors: 0,
  corrections: 2, feedbackPos: 1, feedbackNeg: 0, tokens: 1000,
  taskClass: 'code', awaitingFirstTurn: false, turnHadToolError: false, lastAssistantSeq: null,
  errorSeen: {}, pendingCalls: {},
}

/** A context whose `get` only resolves a name that is in `injected`. */
function makeRuntime(injected: readonly string[]) {
  const services: Record<string, unknown> = {
    sessions: {
      list: () => [{ id: 's1' }],
      get: (id: string) => ({ id }),
    },
    tools: {
      getAll: () => [{ name: 'bash' }, { name: 'web_search' }],
    },
  }
  const ctx = {
    get: (name: string) => (injected.includes(name) ? services[name] : undefined),
  }
  const { ledger } = createFakeLedger()
  const projection = { stateOf: () => STATE }
  return createRuntime({
    ctx: ctx as never,
    config: resolveConfig(undefined),
    ledger,
    targets: createTargetRegistry(),
    projection: projection as never,
    now: () => 1000,
  })
}

test('the plugin injects sessions and tools', () => {
  assert.ok(inject.includes('sessions'), `inject is missing sessions: ${inject.join(', ')}`)
  assert.ok(inject.includes('tools'), `inject is missing tools: ${inject.join(', ')}`)
})

test('windows() returns one window when sessions is injected', () => {
  const runtime = makeRuntime(['sessions', 'tools'])
  const windows = runtime.windows()
  assert.equal(windows.length, 1)
  assert.equal(windows[0]?.sessionId, 's1')
  assert.equal(windows[0]?.taskClass, 'code')
})

test('windows() returns nothing when sessions is not injected', () => {
  const runtime = makeRuntime(['tools'])
  assert.deepEqual(runtime.windows(), [])
})

test('knownTools() returns the tool names when tools is injected', () => {
  const runtime = makeRuntime(['sessions', 'tools'])
  const names = runtime.knownTools()
  assert.ok(names !== undefined)
  assert.deepEqual([...names].sort(), ['bash', 'web_search'])
})

test('knownTools() returns undefined when tools is not injected', () => {
  const runtime = makeRuntime(['sessions'])
  assert.equal(runtime.knownTools(), undefined)
})
