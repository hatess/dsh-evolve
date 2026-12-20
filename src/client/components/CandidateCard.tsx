/**
 * One candidate awaiting review, written as six plain answers.
 *
 * The card exists so a reader can decide without decoding the Host's data
 * model. Each candidate answers the same six questions, in the same order:
 *
 *   1. what it changes — where it lands and what it becomes;
 *   2. why — the raw evidence lines translated into "what happened recently";
 *   3. what is expected — the metric, the direction, the floor, and how much
 *      to trust the number;
 *   4. when it counts as wrong — the falsifier, in words;
 *   5. what happens on approve — takes effect now, the system watches, and
 *      there is a way back;
 *   6. how to decide — approve, dry-run first, or reject, with the reason.
 *
 * The approve / dry-run / reject verbs are unchanged: this component only
 * renders the Host's candidate and reports the click.
 *
 * @module dsh-evolve/client/components/CandidateCard
 */

import { h } from '../h.ts'
import type { Translate } from '../locale.ts'
import { candidateCopy } from '../candidate-copy.ts'
import type { CandidateBudget, CandidateLike } from '../candidate-copy.ts'
import { enumLabel } from '../format.ts'
import { Btn, Chip } from '../ui.tsx'
import { DiffView } from './DiffView.tsx'
import type { ReactNode } from 'react'

/** One candidate as the route returns it. */
export interface CandidateItem extends CandidateLike {
  id: string
  dryRunOutput?: string
}

/** What the card renders. */
export interface CandidateCardProps {
  candidate: CandidateItem
  /** The Host's dry-run text for this candidate, when one was produced. */
  dryRunOutput?: string
  /** The budget the approve action spends, for the "cost" line. */
  budget?: CandidateBudget
  /** The panel's in-flight key, so this row's buttons can show their own. */
  busy: string | null
  /**
   * The policy mode. `dry-run` and `off` never write, so the approve button is
   * disabled with the mode's own hint as its reason. This is a UX guard only;
   * the Host gate still refuses the write.
   */
  mode?: string
  t: Translate
  onApprove: (id: string) => void
  onDryRun: (id: string) => void
  onReject: (id: string) => void
}

/** One question and its answer: a definition row, so it reads as a list. */
function qa(key: string, label: string, body: ReactNode) {
  return h('div', { key, className: 'si-cand-q' }, [
    h('dt', { key: 'label', className: 'si-cand-q-label' }, label),
    h('dd', { key: 'body', className: 'si-cand-q-body' }, body),
  ])
}

/** The card. */
export function CandidateCard(props: CandidateCardProps) {
  const { candidate, t } = props
  const copy = candidateCopy(candidate, t, props.budget)
  const id = candidate.id
  const busy = props.busy
  const diff = props.dryRunOutput
  return h('div', { className: 'si-cand' }, [
    h('div', { key: 'head', className: 'si-cand-head' }, [
      h('span', { key: 'summary', className: 'si-cand-summary' }, candidate.summary),
      h(Chip, { key: 'status', tone: candidate.status === 'dry_ran' ? 'info' : 'warn' }, enumLabel(t, 'candidate.status', candidate.status)),
    ]),
    h('div', { key: 'meta', className: 'si-cand-meta' }, [
      h(Chip, { key: 'layer', tone: 'info' }, enumLabel(t, 'layer', candidate.layer)),
      h(Chip, { key: 'kind' }, enumLabel(t, 'kind', candidate.kind)),
      h('span', { key: 'target', className: 'si-mono' }, candidate.targetId),
      h('span', { key: 'evidence', className: 'si-caption' }, t('candidate.evidence.count', { n: String(candidate.evidence.length) })),
    ]),
    h('dl', { key: 'qa', className: 'si-cand-qa' }, [
      qa('what', t('candidate.qa.what'), [
        h('div', { key: 'target', className: 'si-cand-line' }, copy.whatTarget),
        h('div', { key: 'change', className: 'si-cand-line si-cand-strong' }, copy.whatChange),
        h('div', { key: 'note', className: 'si-cand-note' }, copy.whatNote),
      ]),
      qa('why', t('candidate.qa.why'), [
        h('div', { key: 'intro', className: 'si-caption' }, copy.whyIntro),
        copy.whyLines.length === 0
          ? h('div', { key: 'empty', className: 'si-cand-note' }, t('candidate.why.empty'))
          : h('ul', { key: 'list', className: 'si-cand-evidence' }, copy.whyLines.map((line, index) =>
            h('li', { key: index }, line))),
      ]),
      qa('expect', t('candidate.qa.expect'), [
        h('div', { key: 'value', className: 'si-cand-line si-cand-strong' }, copy.expectValue),
        h('div', { key: 'basis', className: 'si-cand-note', 'data-tone': copy.expectTone }, copy.expectBasis),
      ]),
      qa('falsify', t('candidate.qa.falsify'), [
        h('div', { key: 'plain', className: 'si-cand-line' }, copy.falsifyPlain),
        copy.falsifyRaw === ''
          ? null
          : h('div', { key: 'raw', className: 'si-cand-raw' }, copy.falsifyRaw),
      ]),
      qa('after', t('candidate.qa.after'), [
        h('div', { key: 'text', className: 'si-cand-line' }, copy.afterText),
        copy.afterBudget === undefined
          ? null
          : h('div', { key: 'budget', className: 'si-cand-note', title: t('candidate.after.budget.hint') }, copy.afterBudget),
        h('div', { key: 'rollback', className: 'si-cand-note' }, copy.afterRollback),
      ]),
      qa('choose', t('candidate.qa.choose'), h('div', {
        key: 'verdict',
        className: 'si-cand-verdict',
        'data-tone': copy.recommendationTone,
      }, [
        h('span', { key: 'label', className: 'si-cand-verdict-label' }, copy.recommendationLabel),
        h('span', { key: 'reason', className: 'si-cand-verdict-reason' }, copy.recommendationReason),
      ])),
    ]),
    diff === undefined
      ? null
      : h(DiffView, {
        key: 'diff',
        title: `${enumLabel(t, 'kind', candidate.kind)}/${candidate.targetId}`,
        text: diff,
        t,
      }),
    h('div', { key: 'actions', className: 'si-cand-actions' }, [
      h(Btn, {
        key: 'approve',
        small: true,
        variant: 'primary',
        busy: busy === `approve:${id}`,
        // `dry-run` and `off` never write; the Host gate refuses anyway, so this
        // only stops the user from pressing a button that cannot work.
        disabled: props.mode === 'dry-run' || props.mode === 'off',
        title: props.mode === 'dry-run' || props.mode === 'off'
          ? t(`mode.hint.${props.mode}` as Parameters<Translate>[0])
          : undefined,
        onClick: () => props.onApprove(id),
      }, t('ledger.approve')),
      h(Btn, {
        key: 'dry',
        small: true,
        variant: 'outline',
        busy: busy === `dry:${id}`,
        onClick: () => props.onDryRun(id),
      }, t('ledger.dryRun')),
      h(Btn, {
        key: 'reject',
        small: true,
        variant: 'danger',
        busy: busy === `reject:${id}`,
        onClick: () => props.onReject(id),
      }, t('ledger.reject')),
    ]),
  ])
}
