/**
 * The write-adapter contract for the three learning layers.
 *
 * Every target is reversible: the applier snapshots `before` into the journal,
 * and rollback writes it back through the same adapter
 * (architecture §3.4.6, §5.1).
 *
 * @module dsh-evolve/host/apply/targets/types
 */

import type { Context } from '@deepseek-ai/cordis'
import type { ChangeOp, Layer, TargetType } from '../../ledger/domain.ts'
import type { Ledger } from '../../ledger/store.ts'
import type { Config } from '../../config.ts'

/** One writable target of one layer. */
export interface ChangeTarget {
  /** The target type this adapter writes. */
  readonly type: TargetType
  /** The layer the target belongs to. */
  readonly layer: Layer
  /** Whether rollback can restore the previous value. */
  readonly reversible: boolean
  /** The target's current effective value, or `undefined`. */
  read(op: ChangeOp): unknown
  /** Apply the op's side effect; the applier owns the journal entry. */
  write(op: ChangeOp): void | Promise<void>
}

/** What a target needs from the host. */
export interface TargetEnv {
  /** The opened ledger (journal, tables, policy). */
  readonly ledger: Ledger
  /** The resolved plugin config. */
  readonly config: Config
  /** The host context, for the optional services a target may use. */
  readonly host: Context | undefined
}

/** The env bound for the op currently being read or written. */
const bound: { value: TargetEnv | undefined } = { value: undefined }

/**
 * Run one operation with `env` bound, so every adapter stays a pure function of
 * its op. The applier wraps each read/write in this.
 * @param env - the env to bind.
 * @param operation - the operation to run.
 * @returns the operation's result.
 */
export function withTargetEnv<T>(env: TargetEnv, operation: () => T): T {
  const previous = bound.value
  bound.value = env
  try {
    return operation()
  } finally {
    bound.value = previous
  }
}

/**
 * The env bound by {@link withTargetEnv}.
 * @returns the bound env.
 * @throws when no env is bound, which is a programming error in an adapter.
 */
export function targetEnv(): TargetEnv {
  if (bound.value === undefined) throw new Error('target env is not bound')
  return bound.value
}

/** The latest journal value of one target, or `undefined` when never written. */
export function latestJournalValue(ledger: Ledger, type: TargetType, targetId: string): unknown {
  let value: unknown
  for (const entry of ledger.listJournal()) {
    if (entry.targetType !== type || entry.targetId !== targetId) continue
    if (entry.rolledBackAt !== undefined) continue
    value = entry.after
  }
  return value
}
