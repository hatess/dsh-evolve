/**
 * The prompt surfaces: a capability-layer section (few-shot / strategy /
 * pitfall / distilled skill) and a memory-layer context (preferences / project
 * context / experience), both rendered from the ledger, plus a domain-backed
 * skill provider for the distilled skills.
 *
 * `systemPrompt` and `skills` are optional services, joined through
 * `ctx.inject([...], ...)`; `section()` / `context()` are verified at
 * `Service systemPrompt.section|context`, and the provider contract is
 * `Service skills.registerProvider`.
 *
 * @module dsh-evolve/host/surface/prompt
 */

import type { Runtime } from '../runtime.ts'
import type { ExperienceRecord, JournalEntry } from '../ledger/domain.ts'

/** The prompt section name. */
export const LEARNED_SECTION = 'Evolve:learned'
/** The runtime context name. */
export const MEMORY_CONTEXT = 'Evolve:memory'
/** The skill provider name. */
export const SKILL_PROVIDER = 'Evolve'

/** The config-layer target types whose effective value lives in the journal. */
const JOURNAL_TARGETS: ReadonlySet<string> = new Set(['prompt-section', 'tool-description'])

/**
 * Render the config-layer rules applied through the journal.
 *
 * `prompt-section` and `tool-description` changes are journalled rather than
 * stored in a table, so the prompt has to read the journal: the latest
 * un-rolled-back entry per `(targetType, targetId)` is the effective value, and
 * a rolled-back entry stops rendering. `tool-description` is rendered as a
 * prompt line rather than a registry mutation, because re-registering a tool in
 * the same scope throws.
 *
 * @param runtime - the runtime.
 * @returns the rendered rules, or `''` when there are none.
 */
export function renderJournalRules(runtime: Runtime): string {
  const latest = new Map<string, JournalEntry>()
  for (const entry of runtime.ledger.listJournal()) {
    if (!JOURNAL_TARGETS.has(entry.targetType)) continue
    if (entry.rolledBackAt !== undefined) continue
    const key = `${entry.targetType}::${entry.targetId}`
    const existing = latest.get(key)
    if (existing === undefined || entry.appliedAt >= existing.appliedAt) latest.set(key, entry)
  }
  const lines: string[] = []
  for (const entry of latest.values()) {
    const value = entry.after
    if (value === null || typeof value !== 'object') continue
    const record = value as Record<string, unknown>
    if (entry.targetType === 'prompt-section') {
      // Compatibility: a `tool-strategy` remapped to `prompt-section` before the
      // value shape was fixed wrote `{ whenToUse }` instead of `{ text }`. Read
      // it so those stored records still reach the prompt.
      const text = typeof record.text === 'string'
        ? record.text.trim()
        : typeof record.whenToUse === 'string' ? record.whenToUse.trim() : ''
      if (text.length > 0) lines.push(`- ${text}`)
    } else {
      const description = typeof record.description === 'string' ? record.description.trim() : ''
      if (description.length > 0) lines.push(`- 工具 ${entry.targetId}：${description}`)
    }
  }
  return lines.length === 0 ? '' : `以下是已生效的配置层规则，优先采用：\n${lines.join('\n')}`
}

/** Render the capability-layer learnings. */
export function renderCapability(runtime: Runtime): string {
  const learned: string[] = []
  for (const fewshot of runtime.ledger.listFewshots()) {
    if (!fewshot.enabled) continue
    learned.push(`- [${fewshot.taskClass}] ${fewshot.trigger}: ${fewshot.example}`)
  }
  for (const strategy of runtime.ledger.listStrategies()) {
    if (!strategy.enabled) continue
    learned.push(`- 工具策略 ${strategy.toolName}（${strategy.taskClass}）：用 ${strategy.whenToUse}；不用 ${strategy.whenNotToUse}`)
  }
  for (const pitfall of runtime.ledger.listPitfalls()) {
    if (!pitfall.enabled) continue
    learned.push(`- 已知陷阱 ${pitfall.pattern}：${pitfall.avoidance}`)
  }
  for (const entry of runtime.ledger.listExperiences()) {
    if (entry.archived || entry.kind !== 'skill-distill') continue
    learned.push(`- 技能 ${entry.trigger}：${entry.content}`)
  }
  const blocks: string[] = []
  if (learned.length > 0) blocks.push(`以下是从历史会话蒸馏出的能力层经验，优先采用：\n${learned.join('\n')}`)
  // The journal rules are a separate block: they are config-layer writes, not
  // distilled capability entries, and must not be rendered twice.
  const rules = renderJournalRules(runtime)
  if (rules !== '') blocks.push(rules)
  return blocks.join('\n\n')
}

/** Render the memory-layer learnings. */
export function renderMemory(runtime: Runtime): string {
  const lines: string[] = []
  for (const preference of runtime.ledger.listPreferences()) {
    lines.push(`- 偏好 ${preference.key}：${preference.value}`)
  }
  for (const context of runtime.ledger.listProjectContext()) {
    lines.push(`- 项目约定 ${context.key}：${context.value}`)
  }
  for (const entry of runtime.ledger.listExperiences()) {
    if (entry.archived || entry.layer !== 'memory') continue
    lines.push(`- 经验 ${entry.trigger}：${entry.content}`)
  }
  return lines.length === 0 ? '' : `以下是跨会话记住的用户偏好与项目上下文：\n${lines.join('\n')}`
}

/** Register the prompt section, the memory context, and the skill provider. */
export function registerPrompt(runtime: Runtime): void {
  const ctx = runtime.ctx
  ctx.effect(() => ctx.inject(['systemPrompt'], host => {
    host.effect(() => host.systemPrompt.section({
      name: LEARNED_SECTION,
      order: 420,
      text: () => renderCapability(runtime),
    }), 'Evolve: learned section')
    host.effect(() => host.systemPrompt.context({
      name: MEMORY_CONTEXT,
      order: 420,
      text: () => renderMemory(runtime),
    }), 'Evolve: memory context')
  }), 'Evolve: prompt surfaces')
  ctx.effect(() => ctx.inject(['skills'], host => host.effect(() => host.skills.registerProvider(() => ({
    name: SKILL_PROVIDER,
    async list() {
      return runtime.ledger.listExperiences()
        .filter((entry: ExperienceRecord) => !entry.archived && entry.kind === 'skill-distill')
        .map((entry: ExperienceRecord) => ({
          name: entry.id,
          description: entry.trigger,
          whenToUse: entry.trigger,
          invocation: { modelInvocable: true, userInvocable: true },
          source: 'custom' as const,
          provider: SKILL_PROVIDER,
          rank: 400,
          locator: entry.id,
        }))
    },
    async get(candidate) {
      const entry = runtime.ledger.getExperience(String(candidate.locator))
      if (entry === undefined) return undefined
      return {
        name: entry.id,
        description: entry.trigger,
        whenToUse: entry.trigger,
        invocation: { modelInvocable: true, userInvocable: true },
        source: 'custom' as const,
        provider: SKILL_PROVIDER,
        content: entry.content,
      }
    }
  })), 'Evolve: skill provider')), 'Evolve: skills')
}
