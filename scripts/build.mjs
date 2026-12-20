/**
 * Build script for dsh-evolve.
 *
 * Why a bundler at all: DSH installs a bundle by linking the package directory
 * into the profile's `node_modules`, and Node refuses to strip types for files
 * under `node_modules` ("Stripping types is currently unsupported for files
 * under node_modules"). The runtime artifacts `lib/index.js` and `lib/client.js`
 * therefore have to be plain JavaScript.
 *
 * The build:
 *   1. reads the TypeScript entry and every relative module it reaches,
 *   2. strips types with `node:module.stripTypeScriptTypes`,
 *   3. rewrites relative imports/exports into a tiny module registry,
 *   4. hoists bare imports (zod, @deepseek-ai/*, node:*) to the top of the
 *      bundle as real ESM imports (host) or `require(...)` calls (client).
 *
 * Usage: node scripts/build.mjs
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { stripTypeScriptTypes } from 'node:module'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const HOST_ENTRY = resolve(ROOT, 'src/host/index.ts')
const CLIENT_ENTRY = resolve(ROOT, 'src/client/index.ts')
const PACKAGE_NAME = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).name

/** Strip a leading BOM and normalise line endings so the regexes below are stable. */
function normalise(code) {
  return code.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
}

/** Resolve a relative specifier to an absolute `.ts`/`.tsx` module path. */
function resolveRelative(fromFile, specifier) {
  const base = resolve(dirname(fromFile), specifier)
  const candidates = [base, `${base}.ts`, `${base}.tsx`, resolve(base, 'index.ts'), resolve(base, 'index.tsx')]
  for (const candidate of candidates) {
    try {
      readFileSync(candidate)
      return candidate
    } catch {
      // try the next candidate
    }
  }
  throw new Error(`cannot resolve '${specifier}' from ${relative(ROOT, fromFile)}`)
}

/** Split an import clause into default / namespace / named bindings. */
function parseClause(clause) {
  const out = { defaultName: null, namespaceName: null, named: [] }
  let rest = clause.trim()
  const namespace = rest.match(/^\*\s+as\s+([A-Za-z_$][\w$]*)$/)
  if (namespace) {
    out.namespaceName = namespace[1]
    return out
  }
  const open = rest.indexOf('{')
  if (open >= 0) {
    const before = rest.slice(0, open).replace(/,\s*$/, '').trim()
    if (before) out.defaultName = before
    const close = rest.lastIndexOf('}')
    const inner = rest.slice(open + 1, close)
    for (const raw of inner.split(',')) {
      const part = raw.trim()
      if (!part) continue
      if (/^type\s/.test(part)) continue
      const match = part.match(/^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/)
      if (!match) throw new Error(`unsupported import specifier: ${part}`)
      out.named.push({ imported: match[1], local: match[2] ?? match[1] })
    }
    return out
  }
  if (rest) out.defaultName = rest.replace(/,$/, '').trim()
  return out
}

/** True when a specifier names a bare package rather than a relative module. */
function isBare(specifier) {
  return !specifier.startsWith('.') && !specifier.startsWith('/')
}

/**
 * Rewrite one module body: hoist bare imports, turn relative imports into
 * registry reads, and turn exports into assignments on `exports`.
 * @returns {{ code: string, bare: string[], deps: string[], exports: string[] }}
 */
function transformModule(source, id, resolveId) {
  let code = normalise(source)
  const bare = []
  const deps = []
  const exports = []

  // `export type { A } from './x'` and `export type { A }` are pure type re-exports.
  code = code.replace(/^[ \t]*export\s+type\s*\{[^}]*\}\s*from\s*(['"])[^'"]+\1[ \t]*;?[ \t]*$/gm, '')
  code = code.replace(/^[ \t]*export\s+type\s*\{[^}]*\}[ \t]*;?[ \t]*$/gm, '')

  // `import type { A } from '...'` carries no runtime value.
  code = code.replace(/^[ \t]*import\s+type\s+[\s\S]*?\s+from\s*(['"])[^'"]+\1[ \t]*;?[ \t]*$/gm, '')

  // Side-effect import: `import './x.ts'`.
  code = code.replace(/^[ \t]*import\s+(['"])([^'"]+)\1[ \t]*;?[ \t]*$/gm, (_all, _q, specifier) => {
    if (isBare(specifier)) {
      bare.push(`import ${JSON.stringify(specifier)};`)
      return ''
    }
    const target = toId(resolveId(specifier))
    deps.push(target)
    return `__require(${JSON.stringify(target)});`
  })

  // Value import: `import X from '...'`, `import { a, b as c } from '...'`, `import * as ns from '...'`.
  code = code.replace(
    /^[ \t]*import\s+([\s\S]*?)\s+from\s*(['"])([^'"]+)\2[ \t]*;?[ \t]*$/gm,
    (_all, clause, _q, specifier) => {
      const parsed = parseClause(clause)
      if (isBare(specifier)) {
        const parts = []
        if (parsed.defaultName) parts.push(parsed.defaultName)
        if (parsed.namespaceName) parts.push(`* as ${parsed.namespaceName}`)
        if (parsed.named.length) {
          parts.push(`{ ${parsed.named.map(n => (n.imported === n.local ? n.imported : `${n.imported} as ${n.local}`)).join(', ')} }`)
        }
        bare.push(`import ${parts.join(', ')} from ${JSON.stringify(specifier)};`)
        return ''
      }
      const target = toId(resolveId(specifier))
      deps.push(target)
      const lines = []
      if (parsed.namespaceName) lines.push(`const ${parsed.namespaceName} = __require(${JSON.stringify(target)});`)
      if (parsed.defaultName) lines.push(`const ${parsed.defaultName} = __require(${JSON.stringify(target)}).default;`)
      if (parsed.named.length) {
        const bindings = parsed.named.map(n => (n.imported === n.local ? n.imported : `${n.imported}: ${n.local}`)).join(', ')
        lines.push(`const { ${bindings} } = __require(${JSON.stringify(target)});`)
      }
      return lines.join('\n')
    },
  )

  // `export * from './x'` re-exports every named binding.
  code = code.replace(/^[ \t]*export\s+\*\s+from\s*(['"])([^'"]+)\1[ \t]*;?[ \t]*$/gm, (_all, _q, specifier) => {
    if (isBare(specifier)) throw new Error(`cannot re-export bare module ${specifier}`)
    const target = toId(resolveId(specifier))
    deps.push(target)
    return `Object.assign(exports, __require(${JSON.stringify(target)}));`
  })

  // `export { a, b as c } from './x'` re-exports selected bindings.
  code = code.replace(
    /^[ \t]*export\s+\{([\s\S]*?)\}\s*from\s*(['"])([^'"]+)\2[ \t]*;?[ \t]*$/gm,
    (_all, inner, _q, specifier) => {
      if (isBare(specifier)) throw new Error(`cannot re-export bare module ${specifier}`)
      const target = toId(resolveId(specifier))
      deps.push(target)
      const lines = [`const __reexport = __require(${JSON.stringify(target)});`]
      for (const raw of inner.split(',')) {
        const part = raw.trim()
        if (!part) continue
        const match = part.match(/^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/)
        if (!match) throw new Error(`unsupported re-export specifier: ${part}`)
        const local = match[2] ?? match[1]
        exports.push(local)
        lines.push(`exports.${local} = __reexport.${match[1]};`)
      }
      return lines.join('\n')
    },
  )

  // `export { a, b as c }` exports local bindings.
  code = code.replace(/^[ \t]*export\s+\{([\s\S]*?)\}[ \t]*;?[ \t]*$/gm, (_all, inner) => {
    const lines = []
    for (const raw of inner.split(',')) {
      const part = raw.trim()
      if (!part) continue
      const match = part.match(/^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/)
      if (!match) throw new Error(`unsupported export specifier: ${part}`)
      const local = match[2] ?? match[1]
      exports.push(local)
      lines.push(`exports.${local} = ${match[1]};`)
    }
    return lines.join('\n')
  })

  // `export default expr` becomes `exports.default = expr`.
  code = code.replace(/^[ \t]*export\s+default\s+/gm, (_all, offset) => {
    exports.push('default')
    return 'exports.default = '
  })

  // `export function` / `export async function` / `export class` / `export const|let|var`.
  // The declaration is renamed in place and assigned to `exports` at the end of
  // the module body, where every binding is initialised.
  const declared = []
  code = code.replace(/^[ \t]*export\s+(async\s+function|function|class)\s+([A-Za-z_$][\w$]*)/gm,
    (_all, kind, name) => {
      declared.push(name)
      return `${kind} ${name}`
    })
  code = code.replace(/^[ \t]*export\s+(const|let|var)\s+([A-Za-z_$][\w$]*)/gm,
    (_all, kind, name) => {
      declared.push(name)
      return `${kind} ${name}`
    })
  if (declared.length > 0) {
    code += `\n${declared.map(name => `exports.${name} = ${name};`).join('\n')}\n`
    exports.push(...declared)
  }

  return { code, bare, deps, exports }
}

/** Read + strip + transform one module, then recurse into its relative deps. */
function loadModule(file, modules, order, stack) {
  if (modules.has(file)) return modules.get(file)
  if (stack.includes(file)) throw new Error(`circular import: ${stack.concat(file).map(f => relative(ROOT, f)).join(' -> ')}`)
  const source = readFileSync(file, 'utf8')
  const stripped = stripTypeScriptTypes(normalise(source), { mode: 'strip' })
  const id = toId(file)
  const record = { id, file, code: '', bare: [], deps: [], exports: [] }
  modules.set(file, record)
  const transformed = transformModule(stripped, id, specifier => resolveRelative(file, specifier))
  record.code = transformed.code
  record.bare = transformed.bare
  record.deps = transformed.deps
  record.exports = [...new Set(transformed.exports)]
  for (const dep of transformed.deps) loadModule(dep, modules, order, stack.concat(file))
  order.push(record)
  return record
}

/** Stable module id: a root-relative POSIX path. */
function toId(file) {
  return relative(ROOT, file).split(sep).join('/')
}

/** Emit the registry runtime plus every module definition. */
function emitRegistry(order, entry) {
  const lines = []
  lines.push('const __defs = new Map();')
  lines.push('const __cache = new Map();')
  lines.push('function __define(id, factory) { __defs.set(id, factory); }')
  lines.push('function __require(id) {')
  lines.push('  const cached = __cache.get(id);')
  lines.push('  if (cached !== undefined) return cached.exports;')
  lines.push('  const module = { exports: {} };')
  lines.push('  __cache.set(id, module);')
  lines.push('  const factory = __defs.get(id);')
  lines.push("  if (factory === undefined) throw new Error(`module not found: ${id}`);")
  lines.push('  factory(module.exports, __require);')
  lines.push('  return module.exports;')
  lines.push('}')
  for (const record of order) {
    lines.push(`__define(${JSON.stringify(record.id)}, (exports, __require) => {`)
    lines.push(record.code)
    lines.push('});')
  }
  lines.push(`const __entry = __require(${JSON.stringify(entry.id)});`)
  return lines.join('\n')
}

/** Build the host bundle: bare imports stay real ESM imports at the top. */
function buildHost() {
  const modules = new Map()
  const order = []
  const entry = loadModule(HOST_ENTRY, modules, order, [])
  const bare = [...new Set(order.flatMap(record => record.bare))].sort()
  const header = [
    '/**',
    ' * dsh-evolve — Host bundle (generated by scripts/build.mjs).',
    ' * Source of truth: src/host/**. Do not edit this file by hand.',
    ' */',
    ...bare,
    '',
  ].join('\n')
  const footer = [
    '',
    ...entry.exports.filter(name => name !== 'default').map(name => `export const ${name} = __entry.${name};`),
    '',
  ].join('\n')
  return header + emitRegistry(order, entry) + footer
}

/** Build the client bundle: bare imports become `require(...)` inside the factory. */
function buildClient() {
  const modules = new Map()
  const order = []
  const entry = loadModule(CLIENT_ENTRY, modules, order, [])
  const bare = [...new Set(order.flatMap(record => record.bare))].sort()
  const body = [
    'const __defs = new Map();',
    'const __cache = new Map();',
    'function __define(id, factory) { __defs.set(id, factory); }',
    'function __require(id) {',
    '  const cached = __cache.get(id);',
    '  if (cached !== undefined) return cached.exports;',
    '  const module = { exports: {} };',
    '  __cache.set(id, module);',
    '  const factory = __defs.get(id);',
    "  if (factory === undefined) throw new Error(`module not found: ${id}`);",
    '  factory(module.exports, __require);',
    '  return module.exports;',
    '}',
  ]
  for (const record of order) {
    body.push(`__define(${JSON.stringify(record.id)}, (exports, __require) => {`)
    body.push(record.code)
    body.push('});')
  }
  const requires = bare.map(specifier => {
    const match = specifier.match(/^import\s+(.+)\s+from\s+"([^"]+)";$/)
    if (match === null) return specifier.replace(/^import\s+"([^"]+)";$/, 'require("$1");')
    return `const ${match[1]} = require(${JSON.stringify(match[2])});`
  })
  const lines = [
    '/**',
    ' * dsh-evolve — Client bundle (generated by scripts/build.mjs).',
    ' * Source of truth: src/client/**. Do not edit this file by hand.',
    ' */',
    'window.__ModuleLoader__.load({',
    `  id: ${JSON.stringify(PACKAGE_NAME)},`,
    '  factory(require) {',
    ...requires.map(line => `    ${line}`),
    ...body.map(line => (line === '' ? '' : `    ${line}`)),
    '    const __entry = __require(' + JSON.stringify(entry.id) + ');',
    '    return { inject: __entry.inject, apply: __entry.apply };',
    '  },',
    '});',
    '',
  ]
  return lines.join('\n')
}

function main() {
  // Each module is wrapped in its own function scope, so top-level binding
  // names may repeat across modules without colliding.
  const host = buildHost()
  const client = buildClient()
  mkdirSync(resolve(ROOT, 'lib'), { recursive: true })
  writeFileSync(resolve(ROOT, 'lib/index.js'), host, 'utf8')
  writeFileSync(resolve(ROOT, 'lib/client.js'), client, 'utf8')
  process.stdout.write(`built lib/index.js (${host.length} bytes) and lib/client.js (${client.length} bytes)\n`)
}

main()
