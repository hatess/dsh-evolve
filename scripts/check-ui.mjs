/**
 * The UI guard. `node scripts/build.mjs` proves the bundle compiles; this
 * script proves the things a compile cannot:
 *
 *   1. every visible string key used in `src/client` exists in BOTH
 *      dictionaries, and the two dictionaries have identical key sets;
 *   2. every `--dsw-*` / `--dsh-*` token referenced in `src/client` is in the
 *      verified allowlist in `src/client/styles.ts` — a typo cannot silently
 *      resolve to nothing;
 *   3. no literal colour appears in `src/client` (hex, `rgb()`, `hsl()`, or a
 *      named colour in a colour position);
 *   4. the BUILT client bundle registers its slots and renders the panel,
 *      every section, and every component against a stub React and a canned
 *      Host payload — the closest thing to opening the panel without a browser.
 *
 * Usage: node scripts/check-ui.mjs
 */

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT = resolve(ROOT, 'src/client')
const BUNDLE = resolve(ROOT, 'lib/client.js')
const PACKAGE_NAME = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).name

const failures = []
const notes = []

/** Record a failure. */
function fail(message) {
  failures.push(message)
}

/** Assert a condition. */
function check(condition, message) {
  if (!condition) fail(message)
}

/** Every `.ts`/`.tsx` file under the client directory. */
function clientFiles(dir = CLIENT) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) out.push(...clientFiles(path))
    else if (/\.tsx?$/.test(entry)) out.push(path)
  }
  return out
}

/** The source of every client module, keyed by path. */
const sources = new Map(clientFiles().map(path => [path, readFileSync(path, 'utf8')]))
const allSource = [...sources.values()].join('\n')

/**
 * The same sources with block comments and whole-line `//` comments removed, so
 * a token or colour named in prose is not read as a reference. Strings are left
 * alone: a `//` inside a string is not at a line start.
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter(line => !/^\s*\/\//.test(line))
    .join('\n')
}
const codeSource = [...sources.values()].map(stripComments).join('\n')

// ── 1. locale keys ──────────────────────────────────────────────────────────

/** The keys of one dictionary block in `locale.ts`. */
function dictionaryKeys(source, marker) {
  const start = source.indexOf(marker)
  if (start < 0) return []
  const body = source.slice(start)
  const end = body.indexOf('\n}')
  const block = end < 0 ? body : body.slice(0, end)
  return [...block.matchAll(/^\s*'([^']+)':/gm)].map(match => match[1])
}

const localeSource = readFileSync(resolve(CLIENT, 'locale.ts'), 'utf8')
const enKeys = dictionaryKeys(localeSource, 'export const en = {')
const zhKeys = dictionaryKeys(localeSource, 'export const zh: Record<keyof typeof en, string> = {')
const enSet = new Set(enKeys)
const zhSet = new Set(zhKeys)

check(enKeys.length > 0, 'locale.ts: the English dictionary was not found')
check(zhKeys.length > 0, 'locale.ts: the Chinese dictionary was not found')
for (const key of enKeys) check(zhSet.has(key), `locale.ts: '${key}' is missing from the Chinese dictionary`)
for (const key of zhKeys) check(enSet.has(key), `locale.ts: '${key}' is not in the English dictionary`)

/** Every literal key passed to `t(...)` or `enumLabel(t, '...', ...)`. */
const usedKeys = new Set()
const dynamicPrefixes = new Set()
for (const [path, source] of sources) {
  for (const match of source.matchAll(/\bt\(\s*'([^']+)'/g)) usedKeys.add(match[1])
  for (const match of source.matchAll(/\bt\(\s*"([^"]+)"/g)) usedKeys.add(match[1])
  for (const match of source.matchAll(/\benumLabel\(\s*t\s*,\s*'([^']+)'/g)) dynamicPrefixes.add(match[1])
  // `t(\`prefix.${value}\`)` — the literal prefix must own at least one key.
  for (const match of source.matchAll(/\bt\(\s*`([^`$]+)\$\{/g)) dynamicPrefixes.add(match[1].replace(/\.$/, ''))
  if (path.endsWith('locale.ts')) continue
}

for (const key of usedKeys) check(enSet.has(key), `locale: '${key}' is used in src/client but is not in the dictionaries`)
for (const prefix of dynamicPrefixes) {
  const owner = enKeys.some(key => key.startsWith(`${prefix}.`))
  check(owner, `locale: the dynamic prefix '${prefix}.' owns no key`)
}

// ── 2. theme tokens ─────────────────────────────────────────────────────────

const stylesSource = readFileSync(resolve(CLIENT, 'styles.ts'), 'utf8')
const allowlist = new Set([...stylesSource.matchAll(/'(--ds[w|h]-[a-z0-9-]+)'/g)].map(match => match[1]))
check(allowlist.size > 0, 'styles.ts: the THEME_TOKENS allowlist was not found')

const referenced = new Set([...codeSource.matchAll(/(--ds[w|h]-[a-z0-9-]+)/g)].map(match => match[1]))
for (const token of referenced) {
  check(allowlist.has(token), `theme: '${token}' is referenced but is not in THEME_TOKENS`)
}

// ── 3. literal colours ──────────────────────────────────────────────────────

const NAMED = /\b(white|black|red|green|blue|gray|grey|orange|yellow|purple|pink|brown|cyan|magenta|silver|gold|navy|teal|olive|lime|aqua|fuchsia|maroon|indigo|violet|beige|ivory|khaki|salmon|tan|turquoise|lavender|coral|crimson|chocolate|tomato|orchid|plum|azure|mint|rose)\b(?!-)/i
const COLOUR_POSITION = /(^|[^-a-z])(color|background|background-color|border|border-color|border-top|border-bottom|border-left|border-right|fill|stroke|outline|outline-color|box-shadow|text-decoration-color|caret-color|stop-color)\s*:/i

for (const [path, source] of sources) {
  const lines = stripComments(source).split('\n')
  lines.forEach((line, index) => {
    const where = `${path.replace(ROOT, '')}:${index + 1}`
    if (/#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/.test(line)) {
      fail(`${where}: literal hex colour`)
    }
    if (/\b(rgb|rgba|hsl|hsla)\s*\(/.test(line)) fail(`${where}: literal rgb()/hsl() colour`)
    if (COLOUR_POSITION.test(line) && NAMED.test(line)) fail(`${where}: named colour in a colour position`)
  })
}

// ── 4. render the built bundle ──────────────────────────────────────────────

/**
 * A minimal React: elements, per-component hook frames, and effects that run.
 *
 * `expand` walks an element tree and invokes every function component with its
 * own hook frame, so a section built by `Card` or `MetricDashboard` is visible
 * to the assertions below — the same traversal a renderer performs.
 */
function createReactStub() {
  const frames = [{ values: [], index: 0, effects: [] }]
  const frame = () => frames[frames.length - 1]
  const React = {
    createElement(type, props, ...children) {
      const resolved = {}
      if (props !== null && props !== undefined) {
        for (const [key, value] of Object.entries(props)) resolved[key] = value
      }
      resolved.children = children.length <= 1 ? children[0] : children
      return { type, props: resolved }
    },
    useState(initial) {
      const current = frame()
      const index = current.index++
      if (!(index in current.values)) current.values[index] = typeof initial === 'function' ? initial() : initial
      return [current.values[index], next => {
        current.values[index] = typeof next === 'function' ? next(current.values[index]) : next
      }]
    },
    useCallback(callback) {
      const current = frame()
      const index = current.index++
      if (!(index in current.values)) current.values[index] = callback
      return current.values[index]
    },
    useMemo(factory) {
      const current = frame()
      const index = current.index++
      if (!(index in current.values)) current.values[index] = factory()
      return current.values[index]
    },
    useRef(initial) {
      const current = frame()
      const index = current.index++
      if (!(index in current.values)) current.values[index] = { current: initial }
      return current.values[index]
    },
    useEffect(effect) {
      frame().effects.push(effect)
    },
  }

  /** Invoke every function component in the tree, depth first. */
  function expand(node) {
    if (node === null || node === undefined || typeof node === 'boolean') return null
    if (typeof node === 'string' || typeof node === 'number') return node
    if (Array.isArray(node)) {
      const out = []
      for (const child of node) {
        const expanded = expand(child)
        if (expanded !== null) out.push(expanded)
      }
      return out
    }
    if (typeof node.type === 'function') {
      frames.push({ values: [], index: 0, effects: [] })
      let result
      try {
        result = node.type(node.props)
      } finally {
        frames.pop()
      }
      return expand(result)
    }
    const props = { ...node.props }
    if ('children' in props) props.children = expand(props.children)
    return { type: node.type, props }
  }

  return {
    React,
    expand,
    /** A fresh mount: the panel's hook frame is empty. */
    mount() {
      frames.length = 0
      frames.push({ values: [], index: 0, effects: [] })
    },
    /** A re-render: the panel's hook frame persists, only its cursor resets. */
    begin() {
      const current = frames[0]
      current.index = 0
      current.effects = []
    },
    flushEffects() {
      const effects = frames[0].effects.splice(0)
      for (const effect of effects) effect()
    },
  }
}

/** Collect every string in an element tree. */
function texts(node, out = []) {
  if (node === null || node === undefined || typeof node === 'boolean') return out
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node))
    return out
  }
  if (Array.isArray(node)) {
    for (const child of node) texts(child, out)
    return out
  }
  if (typeof node === 'object' && node.props !== undefined) {
    texts(node.props.children, out)
  }
  return out
}

/** Collect every class name in an element tree. */
function classes(node, out = []) {
  if (node === null || node === undefined || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) classes(child, out)
    return out
  }
  if (typeof node.props?.className === 'string') out.push(node.props.className)
  classes(node.props?.children, out)
  return out
}

/** Count elements whose class list contains `name`. */
function countClass(node, name) {
  return classes(node).filter(value => value.split(/\s+/).includes(name)).length
}

/** A readable outline of a rendered tree, for `node scripts/check-ui.mjs --dump`. */
function outline(node, depth = 0, out = []) {
  if (node === null || node === undefined) return out
  if (typeof node === 'string' || typeof node === 'number') {
    const text = String(node).trim()
    if (text !== '') out.push(`${'  '.repeat(depth)}# ${text.length > 90 ? `${text.slice(0, 90)}…` : text}`)
    return out
  }
  if (Array.isArray(node)) {
    for (const child of node) outline(child, depth, out)
    return out
  }
  const className = typeof node.props?.className === 'string' ? `.${node.props.className.split(/\s+/).join('.')}` : ''
  const tag = typeof node.type === 'string' ? node.type : 'component'
  const label = `${tag}${className}`
  if (label !== tag || depth < 3) out.push(`${'  '.repeat(depth)}${label}`)
  outline(node.props?.children, depth + 1, out)
  return out
}

/** The canned Host payloads, one per `op`. */
function fixture(now) {
  return {
    smartness: {
      ok: true,
      si: 0.724,
      taskClass: 'general',
      windows: 3,
      counts: { turns: 41, completed: 32, firstPass: 26, toolCalls: 58, toolErrors: 5, recurringErrors: 7, corrections: 3, feedbackPos: 8, feedbackNeg: 2, tokens: 39000 },
      curve: [
        { sessionId: 's1', taskClass: 'general', si: 0.66, turns: 12 },
        { sessionId: 's1', taskClass: 'general', si: 0.7, turns: 26 },
        { sessionId: 's1', taskClass: 'general', si: 0.724, turns: 41 },
      ],
      metrics: { S1_TSR: 0.78, S2_FPR: 0.63, S3_TUQ: 0.91, S4_ERR: 0.12, S5_CD: 0.07, S6_EFN: 0.8, S7_CPO: 0.24 },
      trends: { S1_TSR: 'up', S2_FPR: 'up', S3_TUQ: 'up', S4_ERR: 'down', S5_CD: 'down', S6_EFN: 'up', S7_CPO: 'none' },
      samples: { S1_TSR: 41, S2_FPR: 41, S3_TUQ: 58, S4_ERR: 58, S5_CD: 41, S6_EFN: 10, S7_CPO: 32 },
      directions: { S1_TSR: 'higher', S2_FPR: 'higher', S3_TUQ: 'higher', S4_ERR: 'lower', S5_CD: 'lower', S6_EFN: 'higher', S7_CPO: 'lower' },
    },
    loop: { ok: true, pendingReview: 1, observing: 2, pendingDistillation: 1, journal: 3, mode: 'confirm', budgetUsed: 3, budgetMax: 5, minSamples: 5 },
    policy: {
      ok: true,
      policy: {
        enabled: true, mode: 'confirm', cooldownMs: 600000, explorationRate: 0.15, minSamples: 5,
        autoThreshold: 0.6, autoFloor: 0.5, memoryAutoAllowed: false, maxChangesPerWindow: 5, windowMs: 86400000,
      },
    },
    confidence: {
      ok: true,
      items: [
        { key: 'tool-description::web_search', changeType: 'tool-description', targetId: 'web_search', layer: 'config', mean: 0.81, ci95: [0.62, 0.94], n: 12, trend: 'rising', autoEligible: true, state: 'auto_active' },
        { key: 'prompt-tweak::Evolve', changeType: 'prompt-tweak', targetId: 'Evolve', layer: 'config', mean: 0.55, ci95: [0.3, 0.8], n: 4, trend: 'flat', autoEligible: false, state: 'observing' },
        { key: 'preference::tone', changeType: 'preference', targetId: 'tone', layer: 'memory', mean: 0.88, ci95: [0.7, 0.98], n: 9, trend: 'rising', autoEligible: false, state: 'observing' },
      ],
    },
    experiences: {
      ok: true,
      items: [
        { id: 'expr_1', layer: 'memory', kind: 'preference', trigger: '回答先用一句话结论', content: '先给结论，再展开细节', posteriorMean: 0.88, archived: false, source: 'distilled', evidence: { outcomeIds: ['out_1'] }, updatedAt: now - 3600000 },
        { id: 'expr_2', layer: 'capability', kind: 'tool-strategy', trigger: '大文件先定位', content: '先用 grep 定位再 read', posteriorMean: 0.79, archived: false, source: 'distilled', evidence: { outcomeIds: ['out_2'] }, updatedAt: now - 7200000 },
        { id: 'expr_3', layer: 'config', kind: 'prompt-tweak', trigger: '长任务', content: '优先 todo_write', posteriorMean: 0.71, archived: true, source: 'distilled', evidence: { outcomeIds: [] }, updatedAt: now - 86400000 },
      ],
    },
    journal: {
      ok: true,
      items: [
        { id: 'jrnl_1', changeId: 'chg_1', targetType: 'tool-description', targetId: 'web_search', appliedAt: now - 7200000, appliedBy: 'user', outcomeId: 'out_1', before: 'old description', after: 'new description' },
        { id: 'jrnl_2', changeId: 'chg_2', targetType: 'prompt-section', targetId: 'Evolve', appliedAt: now - 3600000, appliedBy: 'auto', outcomeId: 'out_2', before: 'a', after: 'b', rolledBackAt: now - 600000 },
      ],
    },
    outcomes: {
      ok: true,
      items: [
        { id: 'out_1', status: 'measured', taskClass: 'general', changeType: 'tool-description', targetId: 'web_search', result: { metric: 'S3_TUQ', deltaPct: 6.2, verdict: 'improved', n: 12, significance: 0.93 } },
        { id: 'out_2', status: 'measured', taskClass: 'general', changeType: 'prompt-tweak', targetId: 'Evolve', result: { metric: 'S1_TSR', deltaPct: -4.8, verdict: 'worsened', n: 9, significance: 0.31 } },
      ],
    },
    candidates: {
      ok: true,
      items: [
        { id: 'cand_1', kind: 'tool-strategy', layer: 'capability', targetId: 'grep', summary: '大文件先用 grep 定位再 read', expected: { metric: 'S2_FPR', direction: 'up', minDeltaPct: 5 }, falsifier: '一次通过率没有提升', evidence: ['e1', 'e2'], status: 'awaiting_review' },
      ],
    },
  }
}

/** The same payloads with nothing in them, for the empty states. */
function emptyFixture() {
  return {
    smartness: { ok: true, si: 0, taskClass: 'general', windows: 0, counts: {}, curve: [], metrics: {}, trends: {}, samples: {}, directions: {} },
    loop: { ok: true, pendingReview: 0, observing: 0, pendingDistillation: 0, journal: 0, mode: 'confirm', budgetUsed: 0, budgetMax: 5, minSamples: 5 },
    policy: fixture(0).policy,
    confidence: { ok: true, items: [] },
    experiences: { ok: true, items: [] },
    journal: { ok: true, items: [] },
    outcomes: { ok: true, items: [] },
    candidates: { ok: true, items: [] },
  }
}

/** Render the panel through the real registration path. */
async function renderBundle(payloads, entry) {
  const { React, expand, mount, begin, flushEffects } = createReactStub()

  globalThis.window = {
    location: { href: 'http://localhost/' },
    __ModuleLoader__: { load() {} },
  }
  globalThis.fetch = async url => {
    const op = new URL(String(url), 'http://localhost/').searchParams.get('op') ?? ''
    const payload = payloads[op] ?? { ok: false, error: `no fixture for ${op}` }
    // A real Response, not a `{ json() }` stub: `src/client/api.ts` reads
    // `text()`, `ok`, `status` and `statusText` before it parses anything.
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  const slots = []
  const ctx = {
    effect: effect => effect(),
    locale: { register: () => () => {}, bind: () => (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key) },
    slots: {
      inject: (_name, factory) => factory(),
      register: (descriptor, component) => {
        slots.push({ descriptor, component })
        return () => {}
      },
    },
  }
  entry.factory(fakeRequire(React)).apply(ctx)

  const panel = slots.find(slot => slot.descriptor.name === 'main')
  const settings = slots.find(slot => slot.descriptor.name === 'settings.section')
  check(panel !== undefined, 'bundle: the main panel was not registered')
  check(settings !== undefined, 'bundle: the settings section was not registered')
  check(slots.some(slot => slot.descriptor.name === 'sidebar.panellist'), 'bundle: the sidebar entry was not registered')
  if (panel === undefined) return null

  const t = (key, params) => (params ? `${key}|${JSON.stringify(params)}` : key)
  const useSessions = selector => selector({ ids: ['s1', 's2'], byId: { s1: { title: 'Demo session' }, s2: { title: 'Second' } } })

  mount()
  let tree = expand(panel.component({ t, useSessions }))
  flushEffects()
  await new Promise(settle => setTimeout(settle, 30))
  begin()
  tree = expand(panel.component({ t, useSessions }))
  flushEffects()
  const flat = texts(tree).join(' | ')
  const names = classes(tree)

  check(countClass(tree, 'si-root') === 1, 'panel: the root frame did not render')
  check(countClass(tree, 'si-topbar') === 1, 'panel: the control bar did not render')
  check(countClass(tree, 'si-card') >= 7, `panel: expected at least 7 section cards, saw ${countClass(tree, 'si-card')}`)
  check(countClass(tree, 'si-metric') === 7, `panel: expected 7 metric cards, saw ${countClass(tree, 'si-metric')}`)
  check(countClass(tree, 'si-stage') === 7, `panel: expected 7 loop stages, saw ${countClass(tree, 'si-stage')}`)
  check(countClass(tree, 'si-cell') >= 3, `panel: the confidence matrix rendered no cells`)
  check(countClass(tree, 'si-row') >= 2, `panel: the ledger rendered no rows`)
  check(countClass(tree, 'si-exp-row') >= 2, `panel: the experience library rendered no rows`)
  check(countClass(tree, 'si-cand') === 1, `panel: the candidate list did not render`)
  check(countClass(tree, 'si-point') === 3, `panel: the curve rendered no points`)
  check(countClass(tree, 'si-switch-track') === 1, 'panel: the enable switch did not render')
  check(countClass(tree, 'si-seg-item') >= 6, 'panel: the segmented controls did not render')
  check(countClass(tree, 'si-toast') === 0, 'panel: a toast rendered with nothing to report')

  for (const expected of ['si', 'metrics', 'loop.status', 'confidence', 'experiences', 'journal', 'candidate.title']) {
    check(flat.includes(expected), `panel: the localized key '${expected}' never rendered`)
  }
  check(flat.includes('S1_TSR'), 'panel: the metric keys did not render')
  check(flat.includes('+6.2%'), 'panel: the measured effect did not render')
  check(flat.includes('0.72'), 'panel: the smartness value did not render')
  check(names.some(name => name.includes('si-skeleton')) === false, 'panel: skeletons rendered after the load settled')

  // The settings surface renders through the same skin.
  begin()
  const settingsTree = expand(settings.component({ t }))
  flushEffects()
  check(countClass(settingsTree, 'si-scope') === 1, 'settings: the scoped skin did not render')
  check(countClass(settingsTree, 'si-card') === 1, 'settings: the explainer card did not render')

  return { flat, names, tree }
}

/** Render the panel with nothing in it, and check every empty state guides. */
async function renderEmptyStates(entry) {
  const { React, expand, mount, begin, flushEffects } = createReactStub()
  const payloads = emptyFixture()

  globalThis.window = {
    location: { href: 'http://localhost/' },
    __ModuleLoader__: { load() {} },
  }
  globalThis.fetch = async url => {
    const op = new URL(String(url), 'http://localhost/').searchParams.get('op') ?? ''
    // A real Response, matching the contract `src/client/api.ts` reads.
    return new Response(JSON.stringify(payloads[op] ?? { ok: false, error: `no fixture for ${op}` }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  const slots = []
  const ctx = {
    effect: effect => effect(),
    locale: { register: () => () => {}, bind: () => (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key) },
    slots: {
      inject: (_name, factory) => factory(),
      register: (descriptor, component) => {
        slots.push({ descriptor, component })
        return () => {}
      },
    },
  }
  entry.factory(fakeRequire(React)).apply(ctx)
  const panel = slots.find(slot => slot.descriptor.name === 'main')
  if (panel === undefined) return null

  const t = (key, params) => (params ? `${key}|${JSON.stringify(params)}` : key)
  const useSessions = selector => selector({ ids: [], byId: {} })

  mount()
  expand(panel.component({ t, useSessions }))
  flushEffects()
  await new Promise(settle => setTimeout(settle, 30))
  begin()
  const tree = expand(panel.component({ t, useSessions }))
  flushEffects()

  const flat = texts(tree).join(' | ')
  check(countClass(tree, 'si-empty') >= 7, `empty: expected at least 7 empty states, saw ${countClass(tree, 'si-empty')}`)
  check(countClass(tree, 'si-skeleton') === 0, 'empty: skeletons rendered after the load settled')
  check(countClass(tree, 'si-metric') === 0, 'empty: metric cards rendered with no samples')
  for (const expected of ['hero.empty.title', 'metric.empty.title', 'loop.empty.title', 'candidate.empty.title', 'confidence.empty.title', 'experience.empty.title', 'ledger.empty.title']) {
    check(flat.includes(expected), `empty: '${expected}' never rendered`)
  }
  return { flat, names: classes(tree) }
}

/** A `require` that resolves the bundle's bare imports. */
function fakeRequire(React) {
  return specifier => {
    if (specifier === 'react') return React
    throw new Error(`bundle: unexpected bare import '${specifier}'`)
  }
}

// ── run ─────────────────────────────────────────────────────────────────────

notes.push(`locale keys: ${enKeys.length} (zh ${zhKeys.length})`)
notes.push(`theme tokens allowlisted: ${allowlist.size}, referenced: ${referenced.size}`)
notes.push(`client modules scanned: ${sources.size}`)

let rendered = null
let empty = null
try {
  // The bundle registers itself through `window.__ModuleLoader__`; capture the
  // entry once, then drive it twice (populated and empty) with a fresh React.
  const registrations = []
  globalThis.window = {
    location: { href: 'http://localhost/' },
    __ModuleLoader__: { load(entry) { registrations.push(entry) } },
  }
  globalThis.fetch = async () => ({ json: async () => ({ ok: false, error: 'no fixture' }) })
  await import(pathToFileURL(BUNDLE).href)
  const entry = registrations.find(item => item.id === PACKAGE_NAME)
  check(entry !== undefined, `bundle: no module registered under ${PACKAGE_NAME}`)
  if (entry !== undefined) {
    rendered = await renderBundle(fixture(Date.now()), entry)
    empty = await renderEmptyStates(entry)
  }
} catch (error) {
  fail(`render: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
}

// ── 5. the stylesheet and the components agree ──────────────────────────────

/** Every class name a selector in the stylesheet mentions. */
const cssClasses = new Set(
  [...stripComments(stylesSource).matchAll(/(^|[^0-9-])\.([a-z][a-z0-9-]*)/gm)].map(match => match[2]),
)

/** Every class name a component sets, in any state, plus the rendered ones. */
const usedClasses = new Set()
for (const source of sources.values()) {
  for (const match of source.matchAll(/className:\s*'([^']+)'/g)) {
    for (const name of match[1].split(/\s+/)) if (name !== '') usedClasses.add(name)
  }
  for (const match of source.matchAll(/className:\s*\[([^\]]+)\]/g)) {
    for (const part of match[1].matchAll(/'([^']+)'/g)) {
      for (const name of part[1].split(/\s+/)) if (name !== '') usedClasses.add(name)
    }
  }
  for (const match of source.matchAll(/classes\.push\('([^']+)'\)/g)) usedClasses.add(match[1])
}
if (rendered !== null) {
  for (const name of rendered.names) {
    for (const part of name.split(/\s+/)) if (part !== '') usedClasses.add(part)
  }
}
if (empty !== null) {
  for (const name of empty.names) {
    for (const part of name.split(/\s+/)) if (part !== '') usedClasses.add(part)
  }
}

for (const name of usedClasses) {
  check(cssClasses.has(name), `styles: '.${name}' is used by a component but has no rule`)
}
for (const name of cssClasses) {
  check(usedClasses.has(name), `styles: '.${name}' has a rule but no component uses it`)
}
notes.push(`stylesheet classes: ${cssClasses.size}, used: ${usedClasses.size}`)

for (const note of notes) process.stdout.write(`· ${note}\n`)
if (rendered !== null) process.stdout.write(`· rendered ${rendered.names.length} class names, ${rendered.flat.length} characters of text\n`)
if (empty !== null) process.stdout.write(`· empty states: ${empty.flat.length} characters of guidance\n`)

if (process.argv.includes('--dump') && rendered !== null) {
  process.stdout.write(`\n${outline(rendered.tree).join('\n')}\n\n`)
}

if (failures.length > 0) {
  process.stderr.write(`\nUI guard failed with ${failures.length} problem(s):\n`)
  for (const failure of failures) process.stderr.write(`  ✗ ${failure}\n`)
  process.exit(1)
}
process.stdout.write('\nUI guard passed.\n')
