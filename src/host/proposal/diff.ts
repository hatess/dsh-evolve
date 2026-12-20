/**
 * Human-readable diffs of a change: the panel shows `before` vs `after` for
 * every journal entry, and the dry-run output is one of these.
 *
 * @module dsh-evolve/host/proposal/diff
 */

/** Render one value as stable, readable lines. */
function lines(value: unknown): string[] {
  if (value === undefined) return ['(absent)']
  if (typeof value === 'string') return value.split('\n')
  try {
    return JSON.stringify(value, null, 2).split('\n')
  } catch {
    return [String(value)]
  }
}

/**
 * Render a line diff of two values.
 * @param before - the previous value.
 * @param after - the new value.
 * @returns a unified-ish diff with `-` and `+` lines.
 */
export function renderDiff(before: unknown, after: unknown): string {
  const left = lines(before)
  const right = lines(after)
  const output: string[] = []
  const max = Math.max(left.length, right.length)
  for (let index = 0; index < max; index += 1) {
    const a = left[index]
    const b = right[index]
    if (a === b) {
      output.push(`  ${a ?? ''}`)
    } else {
      if (a !== undefined) output.push(`- ${a}`)
      if (b !== undefined) output.push(`+ ${b}`)
    }
  }
  return output.join('\n')
}

/**
 * Render the dry-run preview of a change set: one diff block per op.
 * @param ops - the ops to preview.
 * @param reads - the current value of each op's target, keyed by `targetType/targetId`.
 * @returns the preview text.
 */
export function renderDryRun(ops: ReadonlyArray<{ targetType: string; targetId: string; value?: unknown }>, reads: Readonly<Record<string, unknown>>): string {
  return ops
    .map(op => {
      const key = `${op.targetType}/${op.targetId}`
      return `${key}\n${renderDiff(reads[key], op.value)}`
    })
    .join('\n\n')
}
