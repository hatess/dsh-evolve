/**
 * Plugin Config — the row's `config` in `cordis.patch.yml`.
 *
 * Mechanism: a plugin that declares `Config` validates the row's config at
 * activation (dsh-doc `references/host-plugin.md`). The schema is schemastery;
 * the `object` / `array` / `union` / `default` forms used here are verified at
 * `@deepseek-ai/schemastery/src/index.ts:84-92` and `:556-574`.
 *
 * Every tunable the architecture lists in §3.5 `global` has a default here, so
 * a row that omits a field still gets the documented behaviour.
 *
 * @module dsh-evolve/host/config
 */

import s from '@deepseek-ai/schemastery'

/** Learning-loop modes. `confirm` is the safe default; `auto` needs confidence. */
export const MODES = ['off', 'dry-run', 'confirm', 'auto'] as const
export type Mode = (typeof MODES)[number]

/** SI weights; the architecture's defaults are the sum-1 set below. */
export interface SiWeights {
  S1: number
  S2: number
  S3: number
  S4: number
  S5: number
  S6: number
  S7: number
}

/** Resolved plugin configuration. */
export interface Config {
  /** Master switch; `false` keeps the panel read-only and proposes nothing. */
  enabled: boolean
  /** Learning-loop mode. */
  mode: Mode
  /** SI weights, keyed by metric. */
  siWeights: SiWeights
  /** Drift budget: at most this many applied changes per `windowMs`. */
  maxChangesPerWindow: number
  /** Drift budget window, ms. */
  windowMs: number
  /** Per-target cooldown between two applications, ms. */
  cooldownMs: number
  /** Minimum observations before a config-layer posterior may unlock auto. */
  minSamples: number
  /** Posterior mean required to unlock auto (config layer). */
  autoThreshold: number
  /** Posterior CI lower bound required to unlock auto. */
  autoFloor: number
  /** Minimum observations before a capability-layer posterior may unlock auto. */
  capabilityMinSamples: number
  /** Posterior mean required to unlock auto (capability layer). */
  capabilityAutoThreshold: number
  /** Whether the memory layer may ever auto-apply (default: never). */
  memoryAutoAllowed: boolean
  /** epsilon-greedy exploration share. */
  explorationRate: number
  /** Posterior decay half-life, ms. */
  decayHalfLifeMs: number
  /** Experience-library cap; the lowest-posterior entries are archived first. */
  maxExperiences: number
  /** Whether the optional LLM hypothesis generator is enabled. */
  llmGeneratorEnabled: boolean
  /** Target types auto-apply may touch. */
  allowedTargets: string[]
  /** Target types that are never written, even under `auto`. */
  forbiddenTargets: string[]
}

/** The row's Config schema. */
export const Config: s<Config> = s.object({
  enabled: s.boolean().default(true),
  mode: s.union(['off', 'dry-run', 'confirm', 'auto']).default('confirm'),
  siWeights: s.object({
    S1: s.number().default(0.3),
    S2: s.number().default(0.2),
    S3: s.number().default(0.15),
    S4: s.number().default(0.15),
    S5: s.number().default(0.1),
    S6: s.number().default(0.1),
    S7: s.number().default(0.1),
  }),
  maxChangesPerWindow: s.number().default(5),
  windowMs: s.number().default(86_400_000),
  cooldownMs: s.number().default(600_000),
  minSamples: s.number().default(5),
  autoThreshold: s.number().default(0.6),
  autoFloor: s.number().default(0.5),
  capabilityMinSamples: s.number().default(8),
  capabilityAutoThreshold: s.number().default(0.65),
  memoryAutoAllowed: s.boolean().default(false),
  explorationRate: s.number().default(0.15),
  decayHalfLifeMs: s.number().default(2_592_000_000),
  maxExperiences: s.number().default(500),
  llmGeneratorEnabled: s.boolean().default(false),
  allowedTargets: s.array(s.string()).default([
    'prompt-section',
    'tool-description',
    'plugin-config',
    'settings',
    'fewshot',
    'tool-strategy',
    'skill',
    'pitfall',
    'preference',
    'project-context',
    'experience',
  ]),
  forbiddenTargets: s.array(s.string()).default(['preset-standard', 'preset-cordis', '@deepseek-ai/*']),
})

/** Documented defaults, used when a field is absent from the row. */
export const DEFAULT_CONFIG: Config = {
  enabled: true,
  mode: 'confirm',
  siWeights: { S1: 0.3, S2: 0.2, S3: 0.15, S4: 0.15, S5: 0.1, S6: 0.1, S7: 0.1 },
  maxChangesPerWindow: 5,
  windowMs: 86_400_000,
  cooldownMs: 600_000,
  minSamples: 5,
  autoThreshold: 0.6,
  autoFloor: 0.5,
  capabilityMinSamples: 8,
  capabilityAutoThreshold: 0.65,
  memoryAutoAllowed: false,
  explorationRate: 0.15,
  decayHalfLifeMs: 2_592_000_000,
  maxExperiences: 500,
  llmGeneratorEnabled: false,
  allowedTargets: [
    'prompt-section',
    'tool-description',
    'plugin-config',
    'settings',
    'fewshot',
    'tool-strategy',
    'skill',
    'pitfall',
    'preference',
    'project-context',
    'experience',
  ],
  forbiddenTargets: ['preset-standard', 'preset-cordis', '@deepseek-ai/*'],
}

/**
 * Merge a row config over the defaults, deep-merging `siWeights` and clamping
 * the values the loop relies on.
 * @param config - the row config handed to `apply`.
 * @returns a complete, clamped configuration.
 */
export function resolveConfig(config: Partial<Config> | undefined): Config {
  const source = config ?? {}
  const weights = { ...DEFAULT_CONFIG.siWeights, ...(source.siWeights ?? {}) }
  const mode = MODES.includes(source.mode as Mode) ? (source.mode as Mode) : DEFAULT_CONFIG.mode
  return {
    enabled: source.enabled ?? DEFAULT_CONFIG.enabled,
    mode,
    siWeights: weights,
    maxChangesPerWindow: positive(source.maxChangesPerWindow, DEFAULT_CONFIG.maxChangesPerWindow),
    windowMs: positive(source.windowMs, DEFAULT_CONFIG.windowMs),
    cooldownMs: nonNegative(source.cooldownMs, DEFAULT_CONFIG.cooldownMs),
    minSamples: positive(source.minSamples, DEFAULT_CONFIG.minSamples),
    autoThreshold: unit(source.autoThreshold, DEFAULT_CONFIG.autoThreshold),
    autoFloor: unit(source.autoFloor, DEFAULT_CONFIG.autoFloor),
    capabilityMinSamples: positive(source.capabilityMinSamples, DEFAULT_CONFIG.capabilityMinSamples),
    capabilityAutoThreshold: unit(source.capabilityAutoThreshold, DEFAULT_CONFIG.capabilityAutoThreshold),
    memoryAutoAllowed: source.memoryAutoAllowed ?? DEFAULT_CONFIG.memoryAutoAllowed,
    explorationRate: unit(source.explorationRate, DEFAULT_CONFIG.explorationRate),
    decayHalfLifeMs: positive(source.decayHalfLifeMs, DEFAULT_CONFIG.decayHalfLifeMs),
    maxExperiences: positive(source.maxExperiences, DEFAULT_CONFIG.maxExperiences),
    llmGeneratorEnabled: source.llmGeneratorEnabled ?? DEFAULT_CONFIG.llmGeneratorEnabled,
    allowedTargets: source.allowedTargets ?? [...DEFAULT_CONFIG.allowedTargets],
    forbiddenTargets: source.forbiddenTargets ?? [...DEFAULT_CONFIG.forbiddenTargets],
  }
}

function positive(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

function nonNegative(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback
}

function unit(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : fallback
}
