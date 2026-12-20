/**
 * Owner admission for the panel route. Every privileged HTTP operation is
 * behind the Host's authenticated owner Peer; a non-owner, an unavailable
 * Connection service, or an exception all fail closed
 * (`dsh-purge-community/lib/owner-admission.js:2-36`, verified at
 * `Service connection.admit`).
 *
 * @module dsh-evolve/host/surface/admission
 */

import type { Context } from '@deepseek-ai/cordis'
import type { IncomingMessage, ServerResponse } from 'node:http'

/** One injected scope per context, so `admit()` resolves `connection.authentication`. */
const ownerScopes = new WeakMap<object, { child: Context | undefined }>()

/** Read the Connection service through the property before the lookup. */
function pickConnection(candidate: Context | undefined): Context['connection'] | undefined {
  if (candidate === undefined) return undefined
  try {
    if (candidate.connection !== undefined) return candidate.connection
  } catch {
    // fall through to the lookup
  }
  try {
    return candidate.get('connection')
  } catch {
    return undefined
  }
}

/** Resolve the Connection service on the fiber that will call `admit()`. */
function ownerConnection(ctx: Context): Context['connection'] | undefined {
  const scoped = pickConnection(scopeOf(ctx))
  if (scoped !== undefined) return scoped
  return pickConnection(ctx)
}

/** One injected scope per context; created on first use and dropped on disposal. */
function scopeOf(ctx: Context): Context | undefined {
  const cached = ownerScopes.get(ctx)
  if (cached !== undefined) return cached.child
  const state: { child: Context | undefined } = { child: undefined }
  ownerScopes.set(ctx, state)
  try {
    ctx.inject(['connection', 'connection.authentication'], child => {
      state.child = child
      return () => {
        if (state.child === child) state.child = undefined
      }
    })
  } catch {
    ownerScopes.delete(ctx)
  }
  return state.child
}

/** Prime the injected scope at mount so the first privileged request resolves it. */
export function primeOwnerScope(ctx: Context): void {
  scopeOf(ctx)
}

/** Write a JSON rejection. */
export function reject(response: ServerResponse, status: number, error: string): false {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  response.end(JSON.stringify({ ok: false, error }))
  return false
}

/**
 * Admit one request only when the peer is the owner.
 * @param ctx - the plugin or route context.
 * @param request - the incoming request.
 * @param response - the response to reject with.
 * @returns whether the request is admitted.
 */
export function allowOwnerRequest(ctx: Context, request: IncomingMessage, response: ServerResponse): boolean {
  try {
    const connection = ownerConnection(ctx)
    if (connection === undefined || typeof connection.admit !== 'function') {
      return reject(response, 503, 'Host owner authentication is unavailable.')
    }
    const admission = connection.admit(request)
    if (admission !== null && typeof admission === 'object' && typeof (admission as Promise<unknown>).then === 'function') {
      void Promise.resolve(admission).catch(() => {})
      return reject(response, 503, 'Host owner authentication is unavailable.')
    }
    if (admission === null || typeof admission !== 'object') {
      return reject(response, 503, 'Host owner authentication is unavailable.')
    }
    if ('rejection' in admission) {
      const status = admission.rejection
      return reject(response, status === 401 || status === 403 ? status : 503, 'Host owner authentication required.')
    }
    const principal = (admission as { peer?: { principal?: { kind?: unknown } } }).peer?.principal
    if (principal === undefined || typeof principal.kind !== 'string') {
      return reject(response, 503, 'Host owner authentication is unavailable.')
    }
    if (principal.kind !== 'owner') return reject(response, 403, 'Host owner access required.')
  } catch {
    return reject(response, 503, 'Host owner authentication is unavailable.')
  }
  return true
}

/** Write a JSON response. */
export function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  response.end(JSON.stringify(payload))
}

/** Read a JSON request body with a size cap. */
export async function readJsonBody(request: IncomingMessage, limit = 1 << 20): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string)
    size += buffer.length
    if (size > limit) throw new Error('request body too large')
    chunks.push(buffer)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (text.trim().length === 0) return {}
  const parsed: unknown = JSON.parse(text)
  return parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
}
