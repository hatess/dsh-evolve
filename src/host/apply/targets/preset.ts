/**
 * The `preset` target: inserts a new agent preset through
 * `ctx.agentPresets.register(definition)` (verified at
 * `Service agentPresets.register`; `PresetDefinition` at
 * `dsh-agent-preset-registry/src/definition.ts:5-11`).
 *
 * It only ever INSERTS a new preset row; it never replaces a shipped preset's
 * config (architecture §2.2). `preset-standard` and `preset-cordis` are in the
 * default `forbiddenTargets`, so the guard rejects them before this runs.
 *
 * @module dsh-evolve/host/apply/targets/preset
 */

import type { ChangeTarget } from './types.ts'
import { latestJournalValue, targetEnv } from './types.ts'

/** The `preset` adapter. */
export function presetTarget(): ChangeTarget {
  return {
    type: 'preset',
    layer: 'config',
    reversible: true,
    read(op) {
      return latestJournalValue(targetEnv().ledger, 'preset', op.targetId)
    },
    async write(op) {
      const env = targetEnv()
      const presets = env.host?.get('agentPresets')
      if (presets === undefined) throw new Error('agentPresets service is unavailable; preset target rejected')
      const value = op.value !== null && typeof op.value === 'object' ? (op.value as Record<string, unknown>) : {}
      const description = typeof value.description === 'string' ? value.description : 'Evolve generated preset'
      await presets.register({ id: op.targetId, name: op.targetId, description, plugins: [] })
    },
  }
}
