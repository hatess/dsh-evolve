/**
 * Regression: `defineTool` compiles the parameter spec at registration, and a
 * spec shaped like a raw JSON Schema (`{ type: 'object', properties: {...} }`)
 * throws `parameters.type must be a value schema object`. The tool parameters
 * must be a flat property map (`ParameterSchemaSpec`), so both tools register
 * without throwing.
 *
 * @module dsh-evolve/test/tools.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { registerTools } from '../src/host/surface/tools.ts'

/** A fake runtime that captures the registered tools. */
function fakeRuntime() {
  const registered: string[] = []
  const host = {
    tools: {
      register: (tool: { name: string }) => {
        registered.push(tool.name)
        return () => {}
      },
    },
    effect: (fn: () => unknown) => fn(),
  }
  const ctx = {
    inject: (_names: string[], callback: (scope: unknown) => void) => callback(host),
    effect: (fn: () => unknown) => fn(),
  }
  return { runtime: { ctx } as never, registered }
}

test('both model-facing tools register without a schema error', () => {
  const { runtime, registered } = fakeRuntime()
  assert.doesNotThrow(() => registerTools(runtime))
  assert.deepEqual([...registered].sort(), ['self_iterate_insights', 'self_iterate_propose'])
})

test('the insights tool declares its parameter map, not a JSON Schema root', () => {
  const { runtime, registered } = fakeRuntime()
  registerTools(runtime)
  assert.equal(registered.length, 2)
  // `defineTool` would have thrown before this point on a `{ type: 'object' }`
  // root; reaching here is the assertion.
  assert.ok(registered.includes('self_iterate_insights'))
})
