/**
 * The `settings` target: writes a settings namespace through
 * `ctx.settings.update(ns, patch, expectedRevision)` (verified at
 * `Service settings.update`).
 *
 * @module dsh-evolve/host/apply/targets/settings
 */

import type { ChangeTarget } from './types.ts'
import { latestJournalValue, targetEnv } from './types.ts'

/** The `settings` adapter. */
export function settingsTarget(): ChangeTarget {
  return {
    type: 'settings',
    layer: 'config',
    reversible: true,
    read(op) {
      return latestJournalValue(targetEnv().ledger, 'settings', op.targetId)
    },
    async write(op) {
      const env = targetEnv()
      const settings = env.host?.get('settings')
      if (settings === undefined) throw new Error('settings service is unavailable; settings target rejected')
      const patch = op.value !== null && typeof op.value === 'object' ? (op.value as Record<string, unknown>) : {}
      await settings.update(op.targetId, patch)
    },
  }
}
