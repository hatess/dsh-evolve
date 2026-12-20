/**
 * The main panel (`main` key `Evolve`).
 *
 * Layout, top to bottom, is the architecture's information architecture
 * (§3.6.2) with the presentation rebuilt:
 *
 *   1. a sticky control bar — enable switch, mode, budget, cooldown, scope and
 *      session pickers, refresh;
 *   2. the smartness hero — SI, its delta against the first window, a verdict
 *      chip, the curve, and the attribution of a clicked window;
 *   3. the S1–S7 metric cards;
 *   4. the learning loop's seven stages and their queues;
 *   5. the candidates awaiting review;
 *   6. the confidence matrix (change type × target);
 *   7. the experience library;
 *   8. the change ledger.
 *
 * The panel is root-scoped, so it selects a Session through the slot's
 * `useSessions` hook and asks the Host for that Session's window — or, in the
 * default "all sessions" scope, for the whole comparable set, which is what
 * makes the curve a curve.
 *
 * @module dsh-evolve/client/panel
 */

import { React, h } from './h.ts'
import { apiGet, apiPost } from './api.ts'
import type { Key, Translate } from './locale.ts'
import { STYLE_ID, STYLES } from './styles.ts'
import { SelfIterateGlyph } from './sidebar-entry.tsx'
import { SmartnessCurve } from './components/SmartnessCurve.tsx'
import type { CurvePoint } from './components/SmartnessCurve.tsx'
import { MetricDashboard } from './components/MetricDashboard.tsx'
import type { MetricTrend } from './components/MetricDashboard.tsx'
import { LoopStatus } from './components/LoopStatus.tsx'
import type { LoopStatusView } from './components/LoopStatus.tsx'
import { ConfidenceMatrix } from './components/ConfidenceMatrix.tsx'
import type { ConfidenceCell } from './components/ConfidenceMatrix.tsx'
import { ExperienceLibrary } from './components/ExperienceLibrary.tsx'
import type { ExperienceItem } from './components/ExperienceLibrary.tsx'
import { ChangeLedger } from './components/ChangeLedger.tsx'
import type { JournalItem, OutcomeItem } from './components/ChangeLedger.tsx'
import { CandidateCard } from './components/CandidateCard.tsx'
import type { CandidateItem } from './components/CandidateCard.tsx'
import { ModeSwitch } from './components/ModeSwitch.tsx'
import { Btn, Card, Chip, Empty, Segmented, Skeleton } from './ui.tsx'
import { enumLabel, fixed2, signedFixed, signedPercent, verdictTone } from './format.ts'
import type { Tone } from './format.ts'

/** The slice of the Session list the panel reads. */
interface SessionListStateLike {
  ids: string[]
  byId: Record<string, { title?: string }>
}

/** What the slot injects. */
export interface PanelInjected {
  t: Translate
}

/** What the panel receives. */
export interface PanelProps extends PanelInjected {
  useSessions: <S>(selector: (state: SessionListStateLike) => S) => S
}

/** One outcome, with the attribution fields the ledger does not need. */
interface OutcomeRow extends OutcomeItem {
  changeType?: string
  targetId?: string
  layer?: string
  taskClass?: string
}

/** The slice of the policy the panel displays. */
interface PolicyView {
  enabled: boolean
  mode: string
  cooldownMs: number
  explorationRate: number
  minSamples: number
  autoThreshold: number
  autoFloor: number
  memoryAutoAllowed: boolean
  maxChangesPerWindow: number
  windowMs: number
}

/** Which slice of the data the hero and the curve cover. */
type Scope = 'all' | 'session'

/** The panel's local state. */
interface PanelState {
  loading: boolean
  error: string | null
  si: number
  taskClass: string
  windows: number
  turns: number
  curve: CurvePoint[]
  metrics: Record<string, number>
  trends: Record<string, MetricTrend>
  samples: Record<string, number>
  directions: Record<string, string>
  loop: LoopStatusView
  policy: PolicyView | null
  confidence: ConfidenceCell[]
  experiences: ExperienceItem[]
  journal: JournalItem[]
  outcomes: OutcomeRow[]
  candidates: CandidateItem[]
  mode: string
  query: string
  layer: string
  showArchived: boolean
  scope: Scope
  sessionId: string | null
  selectedPoint: number | null
  confidenceKey: string | null
  expandedJournal: string | null
  dryRun: { id: string; output: string } | null
  busy: string | null
  toast: { text: string; tone: Tone } | null
}

/** The initial state. */
const INITIAL: PanelState = {
  loading: true,
  error: null,
  si: 0,
  taskClass: 'general',
  windows: 0,
  turns: 0,
  curve: [],
  metrics: {},
  trends: {},
  samples: {},
  directions: {},
  loop: { pendingReview: 0, observing: 0, pendingDistillation: 0, journal: 0, mode: 'confirm', budgetUsed: 0, budgetMax: 5 },
  policy: null,
  confidence: [],
  experiences: [],
  journal: [],
  outcomes: [],
  candidates: [],
  mode: 'confirm',
  query: '',
  layer: 'all',
  showArchived: false,
  scope: 'all',
  sessionId: null,
  selectedPoint: null,
  confidenceKey: null,
  expandedJournal: null,
  dryRun: null,
  busy: null,
  toast: null,
}

/** The delta under which a curve is read as flat rather than moving. */
const FLAT_DELTA = 0.005

/** The verdict the hero shows for the current curve. */
function heroVerdict(windows: number, curve: CurvePoint[]): { key: Key; tone: Tone; delta: number } {
  if (windows === 0 || curve.length === 0) return { key: 'hero.verdict.no-data', tone: 'idle', delta: 0 }
  if (curve.length < 2) return { key: 'hero.verdict.insufficient', tone: 'warn', delta: 0 }
  const delta = (curve[curve.length - 1]?.si ?? 0) - (curve[0]?.si ?? 0)
  if (Math.abs(delta) < FLAT_DELTA) return { key: 'hero.verdict.flat', tone: 'idle', delta }
  return delta > 0
    ? { key: 'hero.verdict.improving', tone: 'good', delta }
    : { key: 'hero.verdict.declining', tone: 'bad', delta }
}

/** The panel. */
export function SelfIteratePanel(props: PanelProps) {
  const t = props.t
  const [state, setState] = React.useState<PanelState>(INITIAL)
  const [sessionId, setSessionId] = React.useState<string | null>(null)
  const ledgerRef = React.useRef<HTMLDivElement | null>(null)
  const ids = props.useSessions(value => value.ids)
  const byId = props.useSessions(value => value.byId)
  const activeId = sessionId !== null && ids.includes(sessionId) ? sessionId : ids[0] ?? null

  const patch = React.useCallback((next: Partial<PanelState>) => {
    setState(current => ({ ...current, ...next }))
  }, [])

  const refresh = React.useCallback(async () => {
    try {
      const scoped = state.scope === 'session' && activeId !== null
      const params = scoped ? { sessionId: activeId } : {}
      const [smartness, loop, policy, confidence, experiences, journal, outcomes, candidates] = await Promise.all([
        apiGet('smartness', params),
        apiGet('loop'),
        apiGet('policy'),
        apiGet('confidence'),
        apiGet('experiences'),
        apiGet('journal'),
        apiGet('outcomes'),
        apiGet('candidates'),
      ])
      const counts = (smartness.counts as { turns?: number } | undefined) ?? {}
      const failure = [smartness, loop, confidence, experiences, journal, outcomes, candidates]
        .find(result => result.ok === false)
      patch({
        loading: false,
        error: failure?.error ?? null,
        si: typeof smartness.si === 'number' ? smartness.si : 0,
        taskClass: typeof smartness.taskClass === 'string' ? smartness.taskClass : 'general',
        windows: typeof smartness.windows === 'number' ? smartness.windows : 0,
        turns: typeof counts.turns === 'number' ? counts.turns : 0,
        curve: Array.isArray(smartness.curve) ? (smartness.curve as CurvePoint[]) : [],
        metrics: (smartness.metrics as Record<string, number>) ?? {},
        trends: (smartness.trends as Record<string, MetricTrend>) ?? {},
        samples: (smartness.samples as Record<string, number>) ?? {},
        directions: (smartness.directions as Record<string, string>) ?? {},
        loop: { ...INITIAL.loop, ...(loop as unknown as Partial<LoopStatusView>) },
        policy: (policy.policy as PolicyView | undefined) ?? null,
        confidence: Array.isArray(confidence.items) ? (confidence.items as ConfidenceCell[]) : [],
        experiences: Array.isArray(experiences.items) ? (experiences.items as ExperienceItem[]) : [],
        journal: Array.isArray(journal.items) ? (journal.items as JournalItem[]) : [],
        outcomes: Array.isArray(outcomes.items) ? (outcomes.items as OutcomeRow[]) : [],
        candidates: Array.isArray(candidates.items) ? (candidates.items as CandidateItem[]) : [],
        mode: (loop.policy as { mode?: string } | undefined)?.mode
          ?? (policy.policy as { mode?: string } | undefined)?.mode
          ?? state.mode,
      })
    } catch (error) {
      patch({ loading: false, error: error instanceof Error ? error.message : String(error) })
    }
  }, [activeId, patch, state.mode, state.scope])

  React.useEffect(() => {
    void refresh()
  }, [refresh])

  React.useEffect(() => {
    if (state.toast === null) return
    const timer = setTimeout(() => patch({ toast: null }), 2600)
    return () => clearTimeout(timer)
  }, [state.toast, patch])

  /** Run one write, report it, and re-read. */
  const run = React.useCallback(async (busyKey: string, operation: () => Promise<{ ok: boolean; error?: string }>, toastKey: Key) => {
    patch({ busy: busyKey })
    try {
      const result = await operation()
      if (!result.ok) {
        patch({ busy: null, toast: { text: result.error ?? t('panel.error'), tone: 'bad' } })
        return
      }
      patch({ busy: null, toast: { text: t(toastKey), tone: 'idle' } })
      await refresh()
    } catch (error) {
      patch({ busy: null, toast: { text: error instanceof Error ? error.message : String(error), tone: 'bad' } })
    }
  }, [patch, refresh, t])

  const policy = state.policy
  const verdict = heroVerdict(state.windows, state.curve)
  const selectedPoint = state.selectedPoint === null ? undefined : state.curve[state.selectedPoint]
  const attribution = selectedPoint === undefined
    ? []
    : state.outcomes.filter(item => item.taskClass === selectedPoint.taskClass)
  const openCandidates = state.candidates.filter(candidate => candidate.status === 'awaiting_review' || candidate.status === 'dry_ran')
  const activeMode = policy?.mode ?? state.mode
  const enabled = policy?.enabled ?? true
  const busy = state.busy
  const minSamples = policy?.minSamples ?? state.loop.minSamples

  const scopeControl = h(Segmented, {
    key: 'scope',
    label: t('panel.scope.label'),
    value: state.scope,
    options: [
      { value: 'all', label: t('panel.scope.all'), title: t('panel.scope.all') },
      { value: 'session', label: t('panel.scope.session'), title: t('panel.scope.session') },
    ],
    onChange: value => patch({ scope: value === 'session' ? 'session' : 'all', selectedPoint: null }),
  })

  const sessionPicker = state.scope === 'session'
    ? h('select', {
      key: 'session',
      className: 'si-select',
      'aria-label': t('panel.session.picker'),
      value: activeId ?? '',
      onChange: event => setSessionId((event.target as HTMLSelectElement).value),
    }, ids.length === 0
      ? h('option', { key: 'none', value: '' }, t('panel.session.none'))
      : ids.map(id => h('option', { key: id, value: id }, byId[id]?.title ?? t('panel.session.untitled'))))
    : h(Chip, { key: 'session-count', tone: 'idle', title: t('panel.scope.all') }, t('hero.windows', { n: ids.length }))

  const controls = h(ModeSwitch, {
    key: 'mode',
    enabled,
    mode: activeMode,
    budgetUsed: state.loop.budgetUsed,
    budgetMax: state.loop.budgetMax,
    cooldownMs: policy?.cooldownMs,
    explorationRate: policy?.explorationRate,
    minSamples,
    autoFloor: policy?.autoFloor,
    autoThreshold: policy?.autoThreshold,
    memoryAutoAllowed: policy?.memoryAutoAllowed,
    busy: busy !== null,
    t,
    onToggleEnabled: next => void run('enable', () => apiPost('set-policy', { patch: { enabled: next } }), next ? 'toast.enabled' : 'toast.disabled'),
    onMode: mode => void run('mode', () => apiPost('set-mode', { mode }), 'toast.modeChanged'),
    extra: [
      scopeControl,
      sessionPicker,
      h(Btn, {
        key: 'refresh',
        small: true,
        variant: 'outline',
        busy: busy === 'refresh',
        onClick: () => {
          patch({ busy: 'refresh' })
          void refresh().finally(() => patch({ busy: null }))
        },
      }, t('control.refresh')),
    ],
  })

  const proposeAction = h(Btn, {
    key: 'propose',
    small: true,
    variant: 'primary',
    busy: busy === 'propose',
    onClick: () => void run('propose', () => apiPost('propose', state.scope === 'session' && activeId !== null ? { sessionId: activeId } : {}), 'toast.proposed'),
  }, t('control.propose'))

  const measureAction = h(Btn, {
    key: 'measure',
    small: true,
    variant: 'outline',
    busy: busy === 'measure',
    onClick: () => void run('measure', () => apiPost('measure-now'), 'toast.measured'),
  }, t('control.measure'))

  /** The attribution of the clicked window: same-task-class outcomes. */
  const attributionBlock = selectedPoint === undefined
    ? null
    : h('div', { key: 'attribution', className: 'si-attr' }, [
      h('div', { key: 'head', className: 'si-attr-head' }, [
        h('span', { key: 'title', className: 'si-attr-title' }, t('hero.attribution.title')),
        h('span', { key: 'meta', className: 'si-attr-meta' }, `${t('hero.attribution.si', { v: fixed2(selectedPoint.si) })} · ${t('hero.attribution.turns', { n: selectedPoint.turns })}`),
        h('span', { key: 'count', className: 'si-attr-meta' }, t('hero.attribution.count', { n: attribution.length })),
        h(Btn, {
          key: 'jump',
          small: true,
          variant: 'ghost',
          onClick: () => ledgerRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }),
        }, t('hero.attribution.jump')),
      ]),
      h('div', { key: 'body', className: 'si-attr-body' }, t('hero.attribution.body')),
      attribution.length === 0
        ? h('div', { key: 'empty', className: 'si-caption' }, t('hero.attribution.empty'))
        : h('div', { key: 'list', className: 'si-attr-list' }, attribution.slice(0, 4).map(item => h('div', { key: item.id, className: 'si-attr-row' }, [
          h('span', { key: 'what' }, `${enumLabel(t, 'kind', item.changeType ?? '')} · ${item.targetId ?? '—'}`),
          h('span', { key: 'delta', className: 'si-num' }, item.result === undefined ? '—' : signedPercent(item.result.deltaPct)),
          h(Chip, { key: 'verdict', tone: verdictTone(item.result?.verdict) }, item.result === undefined ? t('ledger.noOutcome') : t(`verdict.${item.result.verdict}` as Key)),
        ]))),
    ])

  /**
   * One candidate awaiting review. The card answers the six plain questions
   * (what / why / expected / falsifier / what happens / how to decide); the
   * verbs and the data they post are unchanged.
   */
  const candidateRow = (candidate: CandidateItem) => h(CandidateCard, {
    key: candidate.id,
    candidate,
    dryRunOutput: state.dryRun !== null && state.dryRun.id === candidate.id ? state.dryRun.output : candidate.dryRunOutput,
    budget: { used: state.loop.budgetUsed, max: state.loop.budgetMax },
    busy,
    mode: state.loop.mode,
    t,
    onApprove: id => void run(`approve:${id}`, () => apiPost('approve', { candidateId: id }), 'toast.applied'),
    onDryRun: id => void run(`dry:${id}`, async () => {
      const result = await apiPost('dry-run', { candidateId: id })
      if (result.ok && typeof result.output === 'string') patch({ dryRun: { id, output: result.output } })
      return result
    }, 'toast.measured'),
    onReject: id => void run(`reject:${id}`, () => apiPost('reject', { candidateId: id }), 'toast.rejected'),
  })

  const sections = state.loading
    ? [
      h('div', { key: 'skeleton', className: 'si-stack' }, [
        h('div', { key: 'hero', className: 'si-skeleton si-skel-block', style: { height: 188 } }),
        h('div', { key: 'grid', className: 'si-skel-grid' }, [
          h(Skeleton, { key: 'a' }), h(Skeleton, { key: 'b' }), h(Skeleton, { key: 'c' }), h(Skeleton, { key: 'd' }),
        ]),
        h('div', { key: 'line', className: 'si-skeleton si-skel-line', style: { width: '55%' } }),
        h('div', { key: 'line2', className: 'si-skeleton si-skel-line', style: { width: '35%' } }),
      ]),
    ]
    : [
      h(Card, {
        key: 'hero',
        title: t('si'),
        count: `${t('hero.windows', { n: state.windows })} · ${t('hero.turns', { n: state.turns })}`,
        hint: t('hero.taskClass', { c: state.taskClass }),
        actions: h(Chip, { key: 'verdict', tone: verdict.tone }, t(verdict.key)),
      }, [
        h('div', { key: 'top', className: 'si-hero-top' }, [
          h('span', { key: 'value', className: 'si-hero-value' }, fixed2(state.si)),
          h('span', { key: 'delta', className: 'si-hero-delta', 'data-tone': verdict.tone }, t('hero.delta', { d: signedFixed(verdict.delta) })),
          h('span', { key: 'baseline', className: 'si-hero-note' }, t('si.delta')),
        ]),
        h(SmartnessCurve, {
          key: 'curve',
          points: state.curve,
          t,
          selectedIndex: state.selectedPoint ?? undefined,
          onPick: (_point, index) => patch({ selectedPoint: state.selectedPoint === index ? null : index }),
        }),
        state.windows === 1
          ? h('div', { key: 'single', className: 'si-hero-note' }, `${t('hero.single.title')} — ${t('hero.single.body')}`)
          : null,
        attributionBlock,
      ].filter(child => child !== null)),
      h(Card, {
        key: 'metrics',
        title: t('metrics'),
        hint: t('metrics.hint'),
      }, [
        h(MetricDashboard, {
          key: 'grid',
          metrics: state.metrics,
          trends: state.trends,
          samples: state.samples,
          directions: state.directions,
          minSamples,
          t,
        }),
      ]),
      h(Card, {
        key: 'loop',
        title: t('loop.status'),
        hint: t('loop.hint'),
        actions: [measureAction, proposeAction],
      }, [
        h(LoopStatus, {
          key: 'strip',
          status: state.loop,
          t,
        }),
      ]),
      h(Card, {
        key: 'candidates',
        title: t('candidate.title'),
        count: openCandidates.length > 0 ? t('candidate.count', { n: openCandidates.length }) : undefined,
        hint: t('candidate.hint'),
        actions: proposeAction,
      }, [
        openCandidates.length === 0
          ? h(Empty, {
            key: 'empty',
            title: t('candidate.empty.title'),
            body: t('candidate.empty.body'),
            actions: proposeAction,
          })
          : h('div', { key: 'list', className: 'si-cands' }, openCandidates.slice(0, 8).map(candidateRow)),
        openCandidates.length > 8
          ? h('div', { key: 'more', className: 'si-caption' }, t('candidate.more', { n: openCandidates.length - 8 }))
          : null,
      ].filter(child => child !== null)),
      h(Card, {
        key: 'confidence',
        title: t('confidence'),
        hint: t('confidence.detail.hint'),
      }, [
        h(ConfidenceMatrix, {
          key: 'matrix',
          cells: state.confidence,
          t,
          autoFloor: policy?.autoFloor,
          autoThreshold: policy?.autoThreshold,
          selectedKey: state.confidenceKey ?? undefined,
          onPick: cell => patch({ confidenceKey: state.confidenceKey === cell.key ? null : cell.key }),
        }),
      ]),
      h(Card, {
        key: 'experiences',
        title: t('experiences'),
        count: t('experience.count', { n: state.experiences.filter(item => !item.archived).length }),
      }, [
        h(ExperienceLibrary, {
          key: 'library',
          items: state.experiences,
          query: state.query,
          layer: state.layer,
          showArchived: state.showArchived,
          t,
          onQuery: query => patch({ query }),
          onLayer: layer => patch({ layer }),
          onToggleArchived: () => patch({ showArchived: !state.showArchived }),
          onForget: id => void run(`forget:${id}`, () => apiPost('forget', { id }), 'toast.forgotten'),
        }),
      ]),
      h('div', { key: 'ledger-anchor', ref: ledgerRef }, h(Card, {
        key: 'ledger',
        title: t('journal'),
        count: t('ledger.count', { n: state.journal.length }),
        hint: t('ledger.hint'),
      }, [
        h(ChangeLedger, {
          key: 'ledger',
          entries: state.journal,
          outcomes: state.outcomes,
          t,
          expandedId: state.expandedJournal,
          onToggle: id => patch({ expandedJournal: state.expandedJournal === id ? null : id }),
          onRollback: journalId => void run(`rollback:${journalId}`, () => apiPost('rollback', { journalId }), 'toast.rolledBack'),
        }),
      ])),
    ]

  return h('div', { className: 'si-root' }, [
    h('style', { key: 'style', id: STYLE_ID }, STYLES),
    h('div', { key: 'scroll', className: 'si-scroll' }, [
      h('div', { key: 'topbar', className: 'si-topbar' }, [
        h('div', { key: 'inner', className: 'si-topbar-inner' }, [
          h('div', { key: 'identity', className: 'si-identity' }, [
            h(SelfIterateGlyph, { key: 'glyph', size: 24, active: true, t }),
            h('div', { key: 'text', className: 'si-identity-text' }, [
              h('div', { key: 'title', className: 'si-title' }, t('panel.title')),
              h('div', { key: 'subtitle', className: 'si-subtitle', title: t('panel.subtitle') }, t('panel.subtitle')),
            ]),
          ]),
          controls,
        ]),
      ]),
      h('div', { key: 'content', className: 'si-content' }, [
        state.error !== null
          ? h('div', { key: 'error', className: 'si-banner', role: 'alert' }, [
            h('span', { key: 'text' }, `${t('panel.error')}: ${state.error}`),
            h('div', { key: 'actions', className: 'si-banner-actions' }, [
              h(Btn, { key: 'retry', small: true, variant: 'outline', onClick: () => void refresh() }, t('panel.retry')),
            ]),
          ])
          : null,
        ...sections,
        state.toast !== null
          ? h('div', {
            key: 'toast',
            className: 'si-toast',
            'data-tone': state.toast.tone === 'bad' ? 'bad' : undefined,
            role: 'status',
            'aria-live': 'polite',
          }, state.toast.text)
          : null,
      ].filter(child => child !== null)),
    ]),
  ])
}
