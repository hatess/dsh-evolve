/**
 * The `plugin-config` target: writes this bundle's own row config through the
 * config editor. The editor is the only sanctioned way to change a row after
 * `apply` returns (dsh-doc `references/configuration.md`).
 *
 * @module dsh-evolve/host/apply/targets/config
 */

import type { ChangeTarget } from './types.ts'
import { latestJournalValue, targetEnv } from './types.ts'

/** The `plugin-config` adapter. */
export function pluginConfigTarget(): ChangeTarget {
  return {
    type: 'plugin-config',
    layer: 'config',
    reversible: true,
    read(op) {
      return latestJournalValue(targetEnv().ledger, 'plugin-config', op.targetId)
    },
    async write(op) {
      const env = targetEnv()
      const host = env.host
      const editor = host?.get('configEditor')
      const entry = host?.fiber.entry
      if (editor === undefined || entry === undefined) {
        throw new Error('configEditor is unavailable in this profile; plugin-config cannot be written')
      }
      const patch = op.value !== null && typeof op.value === 'object' ? (op.value as Record<string, unknown>) : {}
      await editor.edit(entry, current => ({ ...current, ...patch }))
    },
  }
}
