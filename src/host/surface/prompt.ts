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
import type { ExperienceRecord } from '../ledger/domain.ts'

/** The prompt section name. */
export const LEARNED_SECTION = 'Evolve:learned'
/** The runtime context name. */
export const MEMORY_CONTEXT = 'Evolve:memory'
/** The skill provider name. */
export const SKILL_PROVIDER = 'Evolve'

/** Render the capability-layer learnings. */
export function renderCapability(runtime: Runtime): string {
  const lines: string[] = []
  for (const fewshot of runtime.ledger.listFewshots()) {
    if (!fewshot.enabled) continue
    lines.push(`- [${fewshot.taskClass}] ${fewshot.trigger}: ${fewshot.example}`)
  }
  for (const strategy of runtime.ledger.listStrategies()) {
    if (!strategy.enabled) continue
    lines.push(`- 工具策略 ${strategy.toolName}（${strategy.taskClass}）：用 ${strategy.whenToUse}；不用 ${strategy.whenNotToUse}`)
  }
  for (const pitfall of runtime.ledger.listPitfalls()) {
    if (!pitfall.enabled) continue
    lines.push(`- 已知陷阱 ${pitfall.pattern}：${pitfall.avoidance}`)
  }
  for (const entry of runtime.ledger.listExperiences()) {
    if (entry.archived || entry.kind !== 'skill-distill') continue
    lines.push(`- 技能 ${entry.trigger}：${entry.content}`)
  }
  return lines.length === 0 ? '' : `以下是从历史会话蒸馏出的能力层经验，优先采用：\n${lines.join('\n')}`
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
