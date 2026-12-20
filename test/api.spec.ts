/**
 * The Client API never throws on a non-2xx or empty response: it returns a
 * failure envelope so the panel's error banner can show a readable reason
 * instead of `Unexpected end of JSON input`.
 *
 * @module dsh-evolve/test/api.spec
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { apiGet, apiPost } from '../src/client/api.ts'

/** Replace `fetch` for one test and return the restore function. */
function stubFetch(handler: (input: unknown, init?: RequestInit) => Promise<Response>): () => void {
  const original = globalThis.fetch
  globalThis.fetch = handler as typeof fetch
  return () => {
    globalThis.fetch = original
  }
}

test('a 404 with an empty body returns ok:false instead of throwing', async () => {
  const restore = stubFetch(async () => new Response('', { status: 404 }))
  try {
    const result = await apiGet('smartness')
    assert.equal(result.ok, false)
    assert.ok(result.error !== undefined && result.error.includes('404'))
  } finally {
    restore()
  }
})

test('a 401 with an empty body reports the owner gate', async () => {
  const restore = stubFetch(async () => new Response('', { status: 401 }))
  try {
    const result = await apiGet('smartness')
    assert.equal(result.ok, false)
    assert.ok(result.error !== undefined && result.error.includes('401'))
  } finally {
    restore()
  }
})

test('a 500 with a non-JSON body returns ok:false with the status', async () => {
  const restore = stubFetch(async () => new Response('<html>boom</html>', { status: 500 }))
  try {
    const result = await apiGet('loop')
    assert.equal(result.ok, false)
    assert.ok(result.error !== undefined && result.error.includes('500'))
  } finally {
    restore()
  }
})

test('a 200 with a JSON body is parsed', async () => {
  const restore = stubFetch(async () => new Response(JSON.stringify({ ok: true, si: 0.5 }), { status: 200 }))
  try {
    const result = await apiGet('smartness')
    assert.equal(result.ok, true)
    assert.equal(result.si, 0.5)
  } finally {
    restore()
  }
})

test('a 200 with an empty body returns ok:false', async () => {
  const restore = stubFetch(async () => new Response('', { status: 200 }))
  try {
    const result = await apiGet('smartness')
    assert.equal(result.ok, false)
    assert.ok(result.error !== undefined && result.error.length > 0)
  } finally {
    restore()
  }
})

test('a network failure returns ok:false instead of throwing', async () => {
  const restore = stubFetch(async () => {
    throw new TypeError('fetch failed')
  })
  try {
    const result = await apiPost('measure-now')
    assert.equal(result.ok, false)
    assert.ok(result.error !== undefined && result.error.includes('fetch failed'))
  } finally {
    restore()
  }
})

test('apiPost sends the op and parses the envelope', async () => {
  let seen: { url: string; init?: RequestInit } | undefined
  const restore = stubFetch(async (input, init) => {
    seen = { url: String(input), init }
    return new Response(JSON.stringify({ ok: true, applied: 1 }), { status: 200 })
  })
  try {
    const result = await apiPost('set-mode', { mode: 'auto' })
    assert.equal(result.ok, true)
    assert.equal(result.applied, 1)
    assert.ok(seen !== undefined)
    assert.equal(seen.init?.method, 'POST')
    assert.deepEqual(JSON.parse(String(seen.init?.body)), { op: 'set-mode', mode: 'auto' })
  } finally {
    restore()
  }
})
