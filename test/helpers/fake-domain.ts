/**
 * An in-memory stand-in for the `self_iterate` domain, so the store, applier,
 * rollback, and loop can be tested without a storage backend.
 *
 * @module dsh-evolve/test/helpers/fake-domain
 */

import { createLedger } from '../../src/host/ledger/store.ts'
import type { Ledger } from '../../src/host/ledger/store.ts'
import { SELF_ITERATE_DOMAIN } from '../../src/host/ledger/domain.ts'
import type { SelfIterateDomain } from '../../src/host/ledger/domain.ts'

/** One in-memory table. */
class FakeTable {
  readonly records = new Map<string, unknown>()

  get(key: string): unknown {
    return this.records.get(key)
  }

  entries(): IterableIterator<[string, unknown]> {
    return this.records.entries()
  }

  keys(): IterableIterator<string> {
    return this.records.keys()
  }

  get size(): number {
    return this.records.size
  }

  async put(key: string, value: unknown): Promise<void> {
    this.records.set(key, value)
  }

  async delete(key: string): Promise<boolean> {
    return this.records.delete(key)
  }

  async deleteMany(keys: readonly string[]): Promise<number> {
    let count = 0
    for (const key of keys) if (this.records.delete(key)) count += 1
    return count
  }

  async update(key: string, fn: (current: unknown) => unknown): Promise<unknown> {
    const next = fn(this.records.get(key))
    this.records.set(key, next)
    return next
  }
}

/** A fake domain handle. */
export interface FakeDomain {
  readonly name: string
  readonly global: { get(): unknown; set(value: unknown): Promise<void> }
  table(name: string): FakeTable
  close(): Promise<void>
  tables: Map<string, FakeTable>
}

/** Create a fake domain with the policy global pre-filled. */
export function createFakeDomain(): FakeDomain {
  const tables = new Map<string, FakeTable>()
  const initial = SELF_ITERATE_DOMAIN.global?.initial
  const state = { value: initial }
  return {
    name: 'self_iterate',
    global: {
      get: () => state.value,
      set: async value => {
        state.value = value
      },
    },
    table(name: string) {
      let table = tables.get(name)
      if (table === undefined) {
        table = new FakeTable()
        tables.set(name, table)
      }
      return table
    },
    async close() {},
    tables,
  }
}

/** A fake ledger over a fake domain. */
export function createFakeLedger(): { ledger: Ledger; domain: FakeDomain } {
  const domain = createFakeDomain()
  const ledger = createLedger(domain as unknown as SelfIterateDomain)
  return { ledger, domain }
}
