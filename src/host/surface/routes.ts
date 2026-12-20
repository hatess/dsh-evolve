/**
 * The panel's HTTP route. The Client talks to the Host only through this route,
 * and every request passes the owner check first
 * (`dsh-purge-community/lib/index.js:1682-1715` is the verified pattern).
 *
 * @module dsh-evolve/host/surface/routes
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Runtime } from '../runtime.ts'
import { confidenceMatrix, loopStatus, smartness } from '../insight/index.ts'
import { approveCandidate, dryRunCandidate, measureNow, propose, rejectCandidate } from '../loop.ts'
import { rollbackJournal } from '../apply/rollback.ts'
import { forgetExperience } from '../memory/experiences.ts'
import { refreshEligibility } from '../confidence/posteriors.ts'
import { policyFromConfig } from '../ledger/domain.ts'
import { allowOwnerRequest, primeOwnerScope, readJsonBody, reject, sendJson } from './admission.ts'

/** The route path. */
export const ROUTE_PATH = '/dsh-evolve/api'

/** Register the route on the host's web server. */
export function registerRoute(runtime: Runtime): void {
  const ctx: Context = runtime.ctx
  primeOwnerScope(ctx)
  ctx.effect(() => ctx.inject(['webServer'], host => {
    primeOwnerScope(host)
    return host.effect(() => host.webServer.register({
      kind: 'exact',
      path: ROUTE_PATH,
      handler: async (request, response) => {
        if (!allowOwnerRequest(host, request, response)) return
        try {
          const url = new URL(request.url ?? ROUTE_PATH, 'http://localhost')
          if (request.method === 'GET') {
            return handleGet(runtime, url, response)
          }
          if (request.method === 'POST') {
            const body = await readJsonBody(request)
            return await handlePost(runtime, body, response)
          }
          response.writeHead(405, { allow: 'GET, POST' })
          response.end()
        } catch (error) {
          sendJson(response, 400, { ok: false, error: error instanceof Error ? error.message : String(error) })
        }
      },
    }, 'Evolve panel route'))
  }), 'Evolve: panel route')
}

/** Dispatch one GET. */
function handleGet(runtime: Runtime, url: URL, response: import('node:http').ServerResponse): void {
  const op = url.searchParams.get('op') ?? 'smartness'
  const sessionId = url.searchParams.get('sessionId') ?? undefined
  switch (op) {
    case 'smartness':
      return sendJson(response, 200, { ok: true, ...smartness(runtime, sessionId) })
    case 'metrics': {
      const view = smartness(runtime, sessionId)
      return sendJson(response, 200, { ok: true, metrics: view.metrics, si: view.si, taskClass: view.taskClass, labels: view.labels })
    }
    case 'loop':
      return sendJson(response, 200, { ok: true, ...loopStatus(runtime) })
    case 'candidates':
      return sendJson(response, 200, { ok: true, items: runtime.ledger.listCandidates() })
    case 'outcomes':
      return sendJson(response, 200, { ok: true, items: runtime.ledger.listOutcomes() })
    case 'confidence':
      return sendJson(response, 200, { ok: true, items: confidenceMatrix(runtime) })
    case 'experiences':
      return sendJson(response, 200, { ok: true, items: runtime.ledger.listExperiences() })
    case 'journal':
      return sendJson(response, 200, { ok: true, items: runtime.ledger.listJournal() })
    case 'signals':
      return sendJson(response, 200, { ok: true, items: runtime.ledger.listSignals() })
    case 'policy':
      return sendJson(response, 200, { ok: true, policy: runtime.ledger.readPolicy() })
    default:
      return sendJson(response, 400, { ok: false, error: `unknown op: ${op}` })
  }
}

/** Dispatch one POST. */
async function handlePost(runtime: Runtime, body: Record<string, unknown>, response: import('node:http').ServerResponse): Promise<void> {
  const op = typeof body.op === 'string' ? body.op : ''
  switch (op) {
    case 'set-mode': {
      const mode = body.mode
      if (mode !== 'off' && mode !== 'dry-run' && mode !== 'confirm' && mode !== 'auto') {
        return sendJson(response, 400, { ok: false, error: 'mode must be off|dry-run|confirm|auto' })
      }
      const policy = { ...runtime.ledger.readPolicy(), mode }
      await runtime.ledger.writePolicy(policy)
      const updated = refreshEligibility(runtime.ledger, runtime.now())
      return sendJson(response, 200, { ok: true, policy, posteriors: updated })
    }
    case 'set-policy': {
      const patch = body.patch
      if (patch === null || typeof patch !== 'object') return sendJson(response, 400, { ok: false, error: 'patch must be an object' })
      const policy = { ...runtime.ledger.readPolicy(), ...(patch as Record<string, unknown>) }
      await runtime.ledger.writePolicy(policy as typeof policy)
      const updated = refreshEligibility(runtime.ledger, runtime.now())
      return sendJson(response, 200, { ok: true, policy, posteriors: updated })
    }
    case 'propose': {
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : undefined
      const created = await propose(runtime, sessionId)
      return sendJson(response, 200, { ok: true, created })
    }
    case 'approve': {
      const candidateId = typeof body.candidateId === 'string' ? body.candidateId : ''
      const result = await approveCandidate(runtime, candidateId, 'user')
      return sendJson(response, result.ok ? 200 : 400, { ok: result.ok, ...result })
    }
    case 'reject': {
      const candidateId = typeof body.candidateId === 'string' ? body.candidateId : ''
      const ok = await rejectCandidate(runtime, candidateId)
      return sendJson(response, ok ? 200 : 404, { ok })
    }
    case 'dry-run': {
      const candidateId = typeof body.candidateId === 'string' ? body.candidateId : ''
      const result = await dryRunCandidate(runtime, candidateId)
      return sendJson(response, result.ok ? 200 : 400, result)
    }
    case 'rollback': {
      const journalId = typeof body.journalId === 'string' ? body.journalId : ''
      const result = await rollbackJournal({ ledger: runtime.ledger, targets: runtime.targets, config: runtime.config, host: runtime.ctx, now: runtime.now }, journalId, 'user')
      return sendJson(response, result.ok ? 200 : 400, result)
    }
    case 'measure-now': {
      const result = await measureNow(runtime)
      return sendJson(response, 200, { ok: true, ...result })
    }
    case 'forget': {
      const id = typeof body.id === 'string' ? body.id : ''
      const ok = await forgetExperience(runtime.ledger, id)
      return sendJson(response, ok ? 200 : 404, { ok })
    }
    case 'sync-policy': {
      const policy = policyFromConfig(runtime.config)
      await runtime.ledger.writePolicy(policy)
      return sendJson(response, 200, { ok: true, policy })
    }
    default:
      return reject(response, 400, `unknown op: ${op}`)
  }
}
