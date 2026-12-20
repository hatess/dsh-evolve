/**
 * The target registry: one adapter per writable target type, keyed by type.
 *
 * @module dsh-evolve/host/apply/targets
 */

import { TARGET_TYPES } from '../../ledger/domain.ts'
import type { TargetType } from '../../ledger/domain.ts'
import type { ChangeTarget } from './types.ts'
import { capabilityTargets, memoryTargets, promptTargets } from './journal-backed.ts'
import { pluginConfigTarget } from './config.ts'
import { settingsTarget } from './settings.ts'
import { presetTarget } from './preset.ts'

export type { ChangeTarget, TargetEnv } from './types.ts'
export { withTargetEnv, targetEnv, latestJournalValue } from './types.ts'

/** Every adapter, keyed by target type. */
export type TargetRegistry = Readonly<Record<TargetType, ChangeTarget>>

/** Build the registry. */
export function createTargetRegistry(): TargetRegistry {
  const targets = [
    ...promptTargets(),
    pluginConfigTarget(),
    settingsTarget(),
    presetTarget(),
    ...capabilityTargets(),
    ...memoryTargets(),
  ]
  const registry = {} as Record<TargetType, ChangeTarget>
  for (const type of TARGET_TYPES) {
    const found = targets.find(target => target.type === type)
    if (found === undefined) throw new Error(`no target adapter registered for ${type}`)
    registry[type] = found
  }
  return registry
}
