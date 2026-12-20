/**
 * dsh-evolve — Host entry.
 *
 * The plugin turns the session log into a measurable learning loop:
 * signals → hypotheses → change sets → gated application → outcome
 * measurement → posterior update → experience distillation → memory injection.
 *
 * Hard dependencies are only `storageDomain` and `sessionProjections`; every
 * other service is joined optionally through `ctx.inject([...], ...)`, so the
 * plugin degrades instead of failing to mount in a profile without them.
 *
 * @module dsh-evolve/host
 */

import type { Context } from '@deepseek-ai/cordis'
import type { ActionCardResult } from '@deepseek-ai/dsh-action-cards'
import { Config as ConfigSchema, resolveConfig } from './config.ts'
import type { Config } from './config.ts'
import { SELF_ITERATE_DOMAIN, policyFromConfig } from './ledger/domain.ts'
import { createLedger } from './ledger/store.ts'
import { selfIterateMetricsProjection } from './metrics/projection.ts'
import { createTargetRegistry } from './apply/targets/index.ts'
import { createRuntime } from './runtime.ts'
import type { Runtime } from './runtime.ts'
import { registerRoute } from './surface/routes.ts'
import { registerTools } from './surface/tools.ts'
import { registerCommands } from './surface/commands.ts'
import { registerPrompt } from './surface/prompt.ts'
import { registerCandidateCards } from './guard/approval.ts'
import { approveCandidate, measureNow, rejectCandidate, dryRunCandidate, runAuto } from './loop.ts'
import { repairOutcomes } from './outcomes/observer.ts'
import { injectExperiences } from './memory/injector.ts'

/** Cordis plugin name. */
export const name = 'Evolve'

/**
 * Hard dependencies. `sessions` and `tools` must be listed here: Cordis only
 * lets a context read a service through `ctx.get(name)` when the name is in the
 * fiber's inject list (`locate()` in `cordis/lib/index.js`), so without them
 * `ctx.get('sessions')` returns `undefined` and `runtime.windows()` silently
 * returns `[]` — the panel then shows an all-zero dashboard.
 */
export const inject = ['storageDomain', 'sessionProjections', 'sessions', 'tools']

/** The row's Config schema. */
export const Config = ConfigSchema

/** Wire the confirmation card verbs to the loop. */
function registerCards(runtime: Runtime): void {
  registerCandidateCards(runtime.ctx, {
    async approve(candidateId): Promise<ActionCardResult> {
      const result = await approveCandidate(runtime, candidateId, 'user')
      return result.ok
        ? { status: 'settled', decision: { cardId: candidateId as never, action: 'self_iterate_candidate', phase: 'applied', data: { candidateId } } }
        : { status: 'refused', reason: result.error ?? 'apply failed' }
    },
    async reject(candidateId): Promise<ActionCardResult> {
      const ok = await rejectCandidate(runtime, candidateId)
      return ok
        ? { status: 'settled', decision: { cardId: candidateId as never, action: 'self_iterate_candidate', phase: 'rejected', data: { candidateId } } }
        : { status: 'refused', reason: 'candidate not found' }
    },
    async dryRun(candidateId): Promise<ActionCardResult> {
      const result = await dryRunCandidate(runtime, candidateId)
      return result.ok
        ? { status: 'settled', decision: { cardId: candidateId as never, action: 'self_iterate_candidate', phase: 'dry_ran', data: { candidateId, diff: result.output ?? '' } } }
        : { status: 'refused', reason: result.error ?? 'dry run failed' }
    },
  })
}

/** Wire the per-agent memory injector, disposed with the agent. */
function registerInjectors(runtime: Runtime): void {
  const disposers = new Map<string, () => void>()
  runtime.ctx.on('agent/created', ({ agent }) => {
    const dispose = runtime.ctx.effect(() => {
      injectExperiences(runtime.ledger, agent, {
        sessionId: agent.session.id,
        taskClass: runtime.taskClassOf(agent.session.id),
        projectRoot: agent.session.header.cwd,
        limit: 3,
      })
      return () => {
        disposers.delete(agent.id)
      }
    }, 'Evolve: memory injector')
    disposers.set(agent.id, dispose)
  })
  runtime.ctx.on('agent/disposed', ({ agent }) => {
    disposers.get(agent.id)?.()
    disposers.delete(agent.id)
  })
}

/** Advance outcomes and run the auto pass after durable turn boundaries. */
function registerDriver(runtime: Runtime): void {
  let busy = false
  const tick = async (): Promise<void> => {
    if (busy) return
    busy = true
    try {
      await measureNow(runtime)
      await runAuto(runtime)
    } catch {
      // A failed tick must never break the session event feed.
    } finally {
      busy = false
    }
  }
  runtime.ctx.on('session/event', (_session, event) => {
    if (event.type !== 'turn/end' && event.type !== 'feedback/message-put') return
    void tick()
  })
}

/**
 * Activate the plugin.
 * @param ctx - the plugin context.
 * @param config - the row config.
 */
export async function apply(ctx: Context, config: Partial<Config> | undefined): Promise<void> {
  const resolved = resolveConfig(config)

  // The domain handle is owned by this plugin: open it, then register the close
  // as an effect so unloading releases it.
  const domain = await ctx.storageDomain.open(SELF_ITERATE_DOMAIN)
  ctx.effect(() => () => {
    void domain.close()
  }, 'Evolve: ledger domain')

  const ledger = createLedger(domain)
  // One-time policy repair. A policy stored before POLICY_VERSION may carry the
  // pre-v2 `strategy` alias or predate the `skill` target; `readPolicy()` already
  // returns the repaired value from memory, and this persists it once so a later
  // user edit is never overwritten. The write is asynchronous, so it happens
  // here (after the domain opens) rather than inside the synchronous read.
  const repair = await ledger.repairPolicy()
  if (repair !== undefined && (repair.remapped.length > 0 || repair.dropped.length > 0 || repair.added.length > 0)) {
    const parts: string[] = []
    if (repair.remapped.length > 0) parts.push(`remapped ${repair.remapped.map(([from, to]) => `${from}->${to}`).join(', ')}`)
    if (repair.dropped.length > 0) parts.push(`dropped illegal ${repair.dropped.join(', ')}`)
    if (repair.added.length > 0) parts.push(`added ${repair.added.join(', ')}`)
    console.warn(`[Evolve] policy repaired: ${parts.join('; ')}`)
  }
  await ledger.writePolicy(policyFromConfig(resolved))

  const targets = createTargetRegistry()
  const projection = await ctx.sessionProjections.register(selfIterateMetricsProjection)
  ctx.effect(() => () => {
    void projection.dispose()
  }, 'Evolve: metrics projection')

  const runtime = createRuntime({ ctx, config: resolved, ledger, targets, projection })
  // One-time outcome repair: observations written before `expectedMetric`
  // existed were measured on a guessed metric (wrong for every `down` metric),
  // so they are expired and the posteriors are rebuilt from valid measurements.
  const outcomeRepair = repairOutcomes(ledger, runtime.now())
  if (outcomeRepair.expired > 0) {
    console.warn(`[Evolve] outcome repair: expired ${outcomeRepair.expired} legacy observation(s), rebuilt ${outcomeRepair.rebuilt} posterior(s)`)
  }
  if (!resolved.enabled) return

  registerRoute(runtime)
  registerTools(runtime)
  registerCommands(runtime)
  registerPrompt(runtime)
  registerCards(runtime)
  registerInjectors(runtime)
  registerDriver(runtime)
}
