/**
 * The panel route: owner admission, the GET dispatch, and the 400/403 paths.
 *
 * @module dsh-evolve/test/routes.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { allowOwnerRequest } from '../src/host/surface/admission.ts'
import { registerRoute, ROUTE_PATH } from '../src/host/surface/routes.ts'
import { createFakeLedger } from './helpers/fake-domain.ts'
import { createTargetRegistry } from '../src/host/apply/targets/index.ts'
import { resolveConfig } from '../src/host/config.ts'

/** A fake response that records the status and body. */
function fakeResponse() {
  const state = { status: 0, body: '' }
  return {
    state,
    writeHead(status: number) {
      state.status = status
    },
    end(chunk?: string) {
      state.body = typeof chunk === 'string' ? chunk : ''
    },
  }
}

/** A fake context whose `connection.admit` returns the given admission. */
function fakeCtx(admission: unknown) {
  const connection = { admit: () => admission }
  const child = { connection }
  return {
    connection,
    inject: (_names: string[], callback: (scope: unknown) => void) => callback(child),
    get: (name: string) => (name === 'connection' ? connection : child),
    effect: (fn: () => unknown) => fn(),
  }
}

/** A fake host that captures the registered route. */
function fakeHost(admission: unknown) {
  const connection = { admit: () => admission }
  const captured: { route?: { handler: (request: unknown, response: unknown) => Promise<void> } } = {}
  const host = {
    connection,
    effect: (fn: () => unknown) => fn(),
    inject: (_names: string[], callback: (scope: unknown) => void) => callback(host),
    webServer: {
      register: (route: { handler: (request: unknown, response: unknown) => Promise<void> }) => {
        captured.route = route
        return () => {}
      },
    },
  }
  return { host, captured }
}

/** A minimal runtime for the route. */
function fakeRuntime(admission: unknown) {
  const { ledger } = createFakeLedger()
  const { host, captured } = fakeHost(admission)
  const ctx = {
    connection: host.connection,
    inject: (_names: string[], callback: (scope: unknown) => void) => callback(host),
    get: (name: string) => (name === 'connection' ? host.connection : undefined),
    effect: (fn: () => unknown) => fn(),
  }
  const runtime = {
    ctx,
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
  }
  return { runtime, captured }
}

test('a non-owner request is rejected with 403', () => {
  const ctx = fakeCtx({ peer: { principal: { kind: 'user' } } })
  const response = fakeResponse()
  assert.equal(allowOwnerRequest(ctx as never, {} as never, response as never), false)
  assert.equal(response.state.status, 403)
})

test('an unavailable connection fails closed with 503', () => {
  const ctx = { inject: () => {}, get: () => undefined, effect: (fn: () => unknown) => fn() }
  const response = fakeResponse()
  assert.equal(allowOwnerRequest(ctx as never, {} as never, response as never), false)
  assert.equal(response.state.status, 503)
})

test('an owner request is admitted', () => {
  const ctx = fakeCtx({ peer: { principal: { kind: 'owner' } } })
  const response = fakeResponse()
  assert.equal(allowOwnerRequest(ctx as never, {} as never, response as never), true)
})

test('the route serves the smartness view to an owner', async () => {
  const { runtime, captured } = fakeRuntime({ peer: { principal: { kind: 'owner' } } })
  registerRoute(runtime as never)
  assert.ok(captured.route !== undefined)
  const response = fakeResponse()
  await captured.route!.handler({ url: `${ROUTE_PATH}?op=smartness`, method: 'GET' }, response)
  assert.equal(response.state.status, 200)
  const payload = JSON.parse(response.state.body) as { ok: boolean; si: number }
  assert.equal(payload.ok, true)
  assert.equal(typeof payload.si, 'number')
})

test('the route rejects an unknown op with 400', async () => {
  const { runtime, captured } = fakeRuntime({ peer: { principal: { kind: 'owner' } } })
  registerRoute(runtime as never)
  const response = fakeResponse()
  await captured.route!.handler({ url: `${ROUTE_PATH}?op=nope`, method: 'GET' }, response)
  assert.equal(response.state.status, 400)
})

test('the route refuses a non-owner with 403', async () => {
  const { runtime, captured } = fakeRuntime({ peer: { principal: { kind: 'user' } } })
  registerRoute(runtime as never)
  const response = fakeResponse()
  await captured.route!.handler({ url: `${ROUTE_PATH}?op=smartness`, method: 'GET' }, response)
  assert.equal(response.state.status, 403)
})
