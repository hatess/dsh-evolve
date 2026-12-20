/**
 * Plain-language copy for one candidate card.
 *
 * The Host hands the panel a structured candidate: a kind, a target id, an
 * expected metric delta, a falsifier sentence, and raw evidence lines such as
 * `tool/result error web_search::ECONNRESET ×4`. None of that is written for a
 * person. This module turns it into the six answers a reader needs before
 * deciding — what changes, why, what is expected, what would prove it wrong,
 * what happens on approve, and which way to lean — so the card renders a
 * decision instead of a data dump.
 *
 * Presentation only: it never decides a metric, a threshold, or a verdict, and
 * it never invents a number the Host did not send. An evidence line it cannot
 * recognise is shown verbatim, prefixed, rather than dropped.
 *
 * @module dsh-evolve/client/candidate-copy
 */

import type { Key, Translate } from './locale.ts'
import { enumLabel } from './format.ts'

/** The slice of a candidate the copy reads. */
export interface CandidateLike {
  kind: string
  layer: string
  targetId: string
  targetType?: string
  summary: string
  expected: { metric: string; direction: string; minDeltaPct: number }
  falsifier: string
  evidence: readonly string[]
  status: string
}

/** The budget the approve action spends, when the panel knows it. */
export interface CandidateBudget {
  used: number
  max: number
}

/** Which way the card leans. */
export type Recommendation = 'approve' | 'dryRun' | 'reject'

/** The six answers, ready to render. */
export interface CandidateCopy {
  /** Answer 1a: where the change lands, in words. */
  whatTarget: string
  /** Answer 1b: what it is changed into. */
  whatChange: string
  /** Answer 1c: how to see the exact before/after. */
  whatNote: string
  /** Answer 2: "what happened recently", as sentences. */
  whyIntro: string
  whyLines: string[]
  /** Answer 3: the expected effect, and how much to trust it. */
  expectValue: string
  expectBasis: string
  expectTone: 'good' | 'warn' | 'idle'
  /** Answer 4: the result that would prove the suggestion wrong. */
  falsifyPlain: string
  falsifyRaw: string
  /** Answer 5: what approving costs and how to get out. */
  afterText: string
  afterBudget?: string
  afterRollback: string
  /** Answer 6: which way to lean, and why. */
  recommendation: Recommendation
  recommendationLabel: string
  recommendationReason: string
  recommendationTone: 'good' | 'warn' | 'bad'
}

/** The target type each hypothesis kind writes to (mirrors the Host's map). */
const KIND_TARGET: Record<string, string> = {
  'prompt-tweak': 'prompt-section',
  'tool-description': 'tool-description',
  'preset-change': 'preset',
  'config-change': 'plugin-config',
  'skill-distill': 'skill',
  'fewshot-add': 'fewshot',
  'tool-strategy': 'tool-strategy',
  'failure-avoidance': 'pitfall',
  'preference': 'preference',
  'project-context': 'project-context',
  'experience': 'experience',
}

/** The evidence count at which a suggestion stops being a thin guess. */
const THIN_EVIDENCE = 3

/** Translate one raw evidence line into "what happened recently". */
function evidenceLine(raw: string, t: Translate): string {
  const text = raw.trim()
  let match = text.match(/^feedback\/message-put negative ×(\d+)$/)
  if (match !== null) return t('candidate.why.feedback.neg', { n: match[1] ?? '0' })
  match = text.match(/^feedback\/message-put positive ×(\d+)$/)
  if (match !== null) return t('candidate.why.feedback.pos', { n: match[1] ?? '0' })
  match = text.match(/^turn\/end completed (\d+)\/(\d+)$/)
  if (match !== null) return t('candidate.why.completed', { done: match[1] ?? '0', total: match[2] ?? '0' })
  match = text.match(/^tool\/result error (\d+)\/(\d+)$/)
  if (match !== null) return t('candidate.why.toolError', { errors: match[1] ?? '0', total: match[2] ?? '0' })
  match = text.match(/^tool\/result error (.+) ×(\d+)$/)
  if (match !== null) {
    const key = match[1] ?? ''
    const separator = key.indexOf('::')
    const tool = separator < 0 ? key : key.slice(0, separator)
    const code = separator < 0 ? '' : key.slice(separator + 2)
    return t('candidate.why.recurring', { tool, code, n: match[2] ?? '0' })
  }
  match = text.match(/^user\/message correction ×(\d+)$/)
  if (match !== null) return t('candidate.why.correction', { n: match[1] ?? '0' })
  match = text.match(/^assistant\/message usage (\d+) tokens \/ (\d+) turns$/)
  if (match !== null) return t('candidate.why.tokens', { tokens: match[1] ?? '0', turns: match[2] ?? '0' })
  match = text.match(/^turn\/end first-pass (\d+)\/(\d+)$/)
  if (match !== null) return t('candidate.why.firstPass', { pass: match[1] ?? '0', total: match[2] ?? '0' })
  return t('candidate.why.raw', { raw: text })
}

/** The six answers for one candidate. */
export function candidateCopy(candidate: CandidateLike, t: Translate, budget?: CandidateBudget): CandidateCopy {
  const up = candidate.expected.direction !== 'down'
  const metric = enumLabel(t, 'metric', candidate.expected.metric)
  const pct = String(candidate.expected.minDeltaPct)
  const layerLabel = enumLabel(t, 'layer', candidate.layer)
  const targetType = candidate.targetType ?? KIND_TARGET[candidate.kind] ?? ''
  const typeLabel = targetType === '' ? '—' : enumLabel(t, 'target', targetType)
  const evidence = candidate.evidence.filter(line => typeof line === 'string' && line.trim() !== '')
  const count = evidence.length

  const whatTarget = typeLabel === '—'
    ? t('candidate.what.target.bare', { layer: layerLabel, id: candidate.targetId })
    : t('candidate.what.target', { layer: layerLabel, type: typeLabel, id: candidate.targetId })

  const expectBasis = count === 0
    ? { text: t('candidate.expect.basis.guess'), tone: 'idle' as const }
    : count < THIN_EVIDENCE
      ? { text: t('candidate.expect.basis.some', { n: String(count) }), tone: 'warn' as const }
      : { text: t('candidate.expect.basis.data', { n: String(count) }), tone: 'good' as const }

  const recommendation: Recommendation = count === 0
    ? 'reject'
    : candidate.layer === 'memory' || count < THIN_EVIDENCE
      ? 'dryRun'
      : 'approve'

  let label: Key = recommendation === 'approve'
    ? 'candidate.choose.approve'
    : recommendation === 'dryRun' ? 'candidate.choose.dryRun' : 'candidate.choose.reject'
  let reason: Key
  let reasonParams: Record<string, unknown> = {}
  if (candidate.status === 'dry_ran') {
    // The reader has already seen the before/after, so "dry-run first" is stale.
    if (recommendation === 'dryRun') label = 'candidate.choose.approve'
    reason = 'candidate.choose.reason.dryRan'
  } else if (recommendation === 'reject') {
    reason = 'candidate.choose.reason.reject'
  } else if (candidate.layer === 'memory') {
    reason = 'candidate.choose.reason.dryRun.memory'
  } else if (count < THIN_EVIDENCE) {
    reason = 'candidate.choose.reason.dryRun.few'
    reasonParams = { n: String(count) }
  } else {
    reason = 'candidate.choose.reason.approve'
    reasonParams = { n: String(count) }
  }

  return {
    whatTarget,
    whatChange: t('candidate.what.change', { summary: candidate.summary }),
    whatNote: t('candidate.what.note'),
    whyIntro: t('candidate.why.intro', { n: String(count) }),
    whyLines: evidence.map(line => evidenceLine(line, t)),
    expectValue: t('candidate.expect.value', {
      metric,
      direction: up ? t('candidate.expect.up') : t('candidate.expect.down'),
      verb: up ? t('candidate.expect.raise') : t('candidate.expect.lower'),
      pct,
    }),
    expectBasis: expectBasis.text,
    expectTone: expectBasis.tone,
    falsifyPlain: t('candidate.falsify.plain', {
      metric,
      verb: up ? t('candidate.expect.raise') : t('candidate.expect.lower'),
      reverse: up ? t('candidate.expect.lower') : t('candidate.expect.raise'),
    }),
    falsifyRaw: candidate.falsifier.trim() === '' ? '' : t('candidate.falsify.raw', { raw: candidate.falsifier }),
    afterText: t('candidate.after.text'),
    afterBudget: budget === undefined
      ? undefined
      : t('candidate.after.budget', { used: String(budget.used), max: String(budget.max) }),
    afterRollback: t('candidate.after.rollback'),
    recommendation,
    recommendationLabel: t(label),
    recommendationReason: t(reason, reasonParams),
    recommendationTone: recommendation === 'approve' ? 'good' : recommendation === 'dryRun' ? 'warn' : 'bad',
  }
}
