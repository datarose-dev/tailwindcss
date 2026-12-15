import type { __unstable__loadDesignSystem } from 'tailwindcss'

export type DesignSystem = Awaited<ReturnType<typeof __unstable__loadDesignSystem>>

export type CssRule =
  | 'invalid-apply'
  | 'invalid-variant'
  | 'invalid-tailwind-directive'
  | 'deprecated-at-rule'
  | 'invalid-screen'
  | 'unused-theme-token'
  | 'undefined-css-variable'
  | 'duplicate-theme-token'
  | 'missing-source-path'
  | 'empty-source-glob'
  | 'missing-reference'
  | 'circular-import'

export type CssSeverity = 'error' | 'warning' | 'info'

export interface CssFinding {
  rule: CssRule
  severity: CssSeverity
  file: string
  line: number
  group: string
  classes: string[]
  variant: string
  property: string | null
  message: string
  suggestion?: string
}

export interface CssAnalyzeOptions {
  exists?: (path: string) => boolean
  resolvePath?: (fromFile: string, specifier: string) => string
}

export interface CssSource {
  file: string
  source: string
}

interface Source {
  file: string
  source: string
}

interface CssAtRule {
  name: string
  params: string
  start: number
  line: number
  blockStart: number | null
  blockEnd: number | null
}

interface ThemeDeclaration {
  name: string
  value: string
  index: number
  line: number
}

interface ParsedSource {
  source: Source
  lineStarts: number[]
  atRules: CssAtRule[]
  masked: string
}

export function isCssFile(file: string): boolean {
  return /\.css$/i.test(file)
}

export function analyzeCss(
  designSystem: DesignSystem,
  sources: CssSource[],
  usedVariables: Set<string> = new Set(),
  options: CssAnalyzeOptions = {},
): CssFinding[] {
  let parsed = sources
    .filter((source) => isCssFile(source.file))
    .map((source) => {
      let lineStarts = getLineStarts(source.source)
      let masked = maskCssStrings(maskCssComments(source.source))
      return {
        source,
        lineStarts,
        atRules: parseAtRules(maskCssComments(source.source), lineStarts),
        masked,
      }
    })

  if (parsed.length === 0) return []

  let findings: CssFinding[] = []

  analyzeTheme(parsed, usedVariables, findings)
  analyzeVariables(parsed, designSystem, usedVariables, findings)
  analyzeSourceDirectives(parsed, options, findings)
  analyzeMissingReferences(parsed, findings)
  analyzeCircularImports(parsed, findings)
  analyzeDirectives(parsed, designSystem, findings)

  findings.sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.line - b.line ||
      a.rule.localeCompare(b.rule) ||
      a.classes.join(' ').localeCompare(b.classes.join(' ')) ||
      a.message.localeCompare(b.message),
  )
  return findings
}

function analyzeTheme(parsed: ParsedSource[], usedVariables: Set<string>, findings: CssFinding[]) {
  let firstTokens = new Map<
    string,
    { file: string; line: number; value: string; inline: boolean; blockLine: number }
  >()
  let themeTokens: Array<{
    name: string
    file: string
    line: number
    inline: boolean
  }> = []

  for (let entry of parsed) {
    for (let rule of entry.atRules) {
      if (rule.name !== 'theme' || rule.blockStart === null || rule.blockEnd === null) continue
      let modifiers = new Set(rule.params.trim().split(/\s+/).filter(Boolean))
      if (modifiers.has('default')) continue
      let inline = modifiers.has('inline')

      for (let declaration of parseDeclarations(
        entry.source.source,
        rule.blockStart + 1,
        rule.blockEnd - 1,
        entry.lineStarts,
      )) {
        if (declaration.value === 'initial') continue
        let existing = firstTokens.get(declaration.name)
        if (existing !== undefined) {
          findings.push({
            rule: 'duplicate-theme-token',
            severity: 'warning',
            file: entry.source.file,
            line: declaration.line,
            group: '@theme',
            classes: [declaration.name],
            variant: '',
            property: null,
            message: `Theme token \`${declaration.name}\` is already defined at ${existing.file}:${existing.line}.`,
          })
          continue
        }
        firstTokens.set(declaration.name, {
          file: entry.source.file,
          line: declaration.line,
          value: declaration.value,
          inline,
          blockLine: rule.line,
        })
        themeTokens.push({
          name: declaration.name,
          file: entry.source.file,
          line: declaration.line,
          inline,
        })
      }
    }
  }

  // CSS references include `var(--token)` and `theme(--token)` in any CSS
  // source. Class usage was collected from compiled candidates by the caller.
  let used = new Set(usedVariables)
  for (let entry of parsed) {
    for (let match of entry.masked.matchAll(/(?<![A-Za-z0-9_-])var\(\s*(--[A-Za-z0-9_-]+)/g)) {
      used.add(match[1])
    }
    for (let match of entry.masked.matchAll(
      /(?<![A-Za-z0-9_-])theme\(\s*(--[A-Za-z0-9_-]+)(?![A-Za-z0-9_-])/g,
    )) {
      used.add(match[1])
    }
  }

  for (let token of themeTokens) {
    // `@theme inline` values are substituted into utilities without emitting
    // `var(--token)`, so their usage cannot be proven from compiled CSS.
    if (token.inline || used.has(token.name)) continue
    findings.push({
      rule: 'unused-theme-token',
      severity: 'info',
      file: token.file,
      line: token.line,
      group: '@theme',
      classes: [token.name],
      variant: '',
      property: null,
      message: `Theme token \`${token.name}\` is not used.`,
    })
  }
}

function analyzeVariables(
  parsed: ParsedSource[],
  designSystem: DesignSystem,
  usedVariables: Set<string>,
  findings: CssFinding[],
) {
  let defined = collectDefinedVariables(parsed, designSystem)

  for (let entry of parsed) {
    let { source, lineStarts, masked } = entry
    for (let match of masked.matchAll(/(?<![A-Za-z0-9_-])var\(\s*([^,)]*)(,)?/g)) {
      let raw = match[1].trim()
      let hasFallback = match[2] === ','
      let line = lineAt(lineStarts, match.index ?? 0)
      let call = `var(${raw})`

      if (raw === '' || !/^--[A-Za-z0-9_-]+$/.test(raw)) {
        findings.push({
          rule: 'undefined-css-variable',
          severity: 'warning',
          file: source.file,
          line,
          group: call,
          classes: raw === '' ? ['var()'] : [raw],
          variant: '',
          property: null,
          message:
            raw === ''
              ? 'CSS variable reference is missing a variable name.'
              : `Invalid CSS variable reference \`${call}\`: custom properties must start with \`--\`.`,
        })
        continue
      }

      usedVariables.add(raw)
      if (defined.has(raw) || hasFallback || raw.startsWith('--tw-')) continue

      let suggestion = closest(raw, [...defined])
      findings.push({
        rule: 'undefined-css-variable',
        severity: 'warning',
        file: source.file,
        line,
        group: call,
        classes: [raw],
        variant: '',
        property: null,
        message: `\`${call}\` references an undefined CSS variable.${
          suggestion ? ` Did you mean \`${suggestion}\`?` : ''
        }`,
        ...(suggestion ? { suggestion } : {}),
      })
    }

    for (let match of masked.matchAll(
      /(?<![A-Za-z0-9_-])theme\(\s*(--[A-Za-z0-9_-]+)(?:\s*[,)]|\s*$)/g,
    )) {
      let name = match[1]
      usedVariables.add(name)
      if (defined.has(name)) continue
      let suggestion = closest(name, [...defined])
      findings.push({
        rule: 'undefined-css-variable',
        severity: 'warning',
        file: source.file,
        line: lineAt(lineStarts, match.index ?? 0),
        group: `theme(${name})`,
        classes: [name],
        variant: '',
        property: null,
        message: `\`theme(${name})\` references an undefined theme token.${
          suggestion ? ` Did you mean \`${suggestion}\`?` : ''
        }`,
        ...(suggestion ? { suggestion } : {}),
      })
    }
  }
}

function analyzeSourceDirectives(
  parsed: ParsedSource[],
  options: CssAnalyzeOptions,
  findings: CssFinding[],
) {
  for (let entry of parsed) {
    for (let rule of entry.atRules) {
      if (rule.name !== 'source') continue
      let params = rule.params.trim()
      let body = params.replace(/^not(?:\s+|$)/, '').trim()
      let line = lineAt(entry.lineStarts, rule.start)

      if (/^inline\s*\(/i.test(body)) {
        let strings = extractQuotedStrings(body)
        if (strings.length === 0) {
          findings.push(sourceCssFinding(entry.source.file, line, params, '', 'empty-source-glob'))
          continue
        }
        for (let value of strings) {
          if (value.trim() === '') {
            findings.push(
              sourceCssFinding(entry.source.file, line, params, value, 'empty-source-glob'),
            )
          }
        }
        continue
      }

      let strings = extractQuotedStrings(body)
      if (strings.length === 0) {
        if (body !== '') {
          findings.push(
            sourceCssFinding(entry.source.file, line, params, body, 'missing-source-path'),
          )
        }
        continue
      }

      for (let value of strings) {
        if (value.trim() === '') {
          findings.push(
            sourceCssFinding(entry.source.file, line, params, value, 'missing-source-path'),
          )
          continue
        }
        if (options.exists === undefined || options.resolvePath === undefined) continue
        let target = resolveSourceTarget(entry.source.file, value, options.resolvePath)
        if (!options.exists(target)) {
          findings.push(
            sourceCssFinding(entry.source.file, line, params, value, 'missing-source-path'),
          )
        }
      }
    }
  }
}

function sourceCssFinding(
  file: string,
  line: number,
  params: string,
  value: string,
  rule: 'missing-source-path' | 'empty-source-glob',
): CssFinding {
  let message =
    rule === 'empty-source-glob'
      ? 'The `@source inline()` glob is empty.'
      : `The \`@source\` path \`${value}\` does not exist.`
  return {
    rule,
    severity: 'warning',
    file,
    line,
    group: `@source ${params}`,
    classes: [value],
    variant: '',
    property: null,
    message,
  }
}

function analyzeMissingReferences(parsed: ParsedSource[], findings: CssFinding[]) {
  for (let entry of parsed) {
    if (!/\.module\.css$/i.test(entry.source.file)) continue
    if (/(?<![A-Za-z0-9_-])@reference\b/.test(entry.masked)) continue

    let importsTailwind = entry.atRules.some((rule) => {
      if (rule.name !== 'import') return false
      let specifier = parseImportSpecifier(rule.params)
      return specifier !== null && /^tailwindcss(?:$|\/)/.test(specifier)
    })
    if (importsTailwind) continue

    let feature = firstTailwindFeature(entry.masked)
    if (feature === null) continue

    findings.push({
      rule: 'missing-reference',
      severity: 'warning',
      file: entry.source.file,
      line: lineAt(entry.lineStarts, feature.index),
      group: feature.name,
      classes: [feature.name],
      variant: '',
      property: null,
      message: `CSS module uses \`${feature.name}\` without a \`@reference\` directive.`,
      suggestion: '@reference',
    })
  }
}

function firstTailwindFeature(masked: string): { index: number; name: string } | null {
  let candidates: Array<{ index: number; name: string }> = []
  let patterns: Array<{ regex: RegExp; name: string }> = [
    { regex: /(?<![A-Za-z0-9_-])@apply\b/g, name: '@apply' },
    { regex: /(?<![A-Za-z0-9_-])@variant\b/g, name: '@variant' },
    { regex: /(?<![A-Za-z0-9_-])@utility\b/g, name: '@utility' },
    { regex: /(?<![A-Za-z0-9_-])@custom-variant\b/g, name: '@custom-variant' },
    { regex: /(?<![A-Za-z0-9_-])theme\s*\(/g, name: 'theme()' },
  ]
  for (let pattern of patterns) {
    for (let match of masked.matchAll(pattern.regex)) {
      candidates.push({ index: match.index ?? 0, name: pattern.name })
      break
    }
  }
  candidates.sort((a, b) => a.index - b.index)
  return candidates[0] ?? null
}

function analyzeCircularImports(parsed: ParsedSource[], findings: CssFinding[]) {
  interface Node {
    source: Source
    imports: Array<{ target: string; specifier: string; line: number }>
  }

  let nodes = new Map<string, Node>()
  for (let entry of parsed) {
    let key = normalizeFileKey(entry.source.file)
    let imports: Node['imports'] = []
    for (let rule of entry.atRules) {
      if (rule.name !== 'import') continue
      let specifier = parseImportSpecifier(rule.params)
      if (specifier === null) continue
      let target = resolveFileKey(key, specifier)
      if (target === null) continue
      imports.push({
        target,
        specifier,
        line: lineAt(entry.lineStarts, rule.start),
      })
    }
    nodes.set(key, { source: entry.source, imports })
  }

  for (let node of nodes.values()) {
    node.imports = node.imports.filter((edge) => nodes.has(edge.target))
  }

  let state = new Map<string, 0 | 1 | 2>()
  let stack: string[] = []
  let reported = new Set<string>()

  function visit(key: string) {
    state.set(key, 1)
    stack.push(key)
    let node = nodes.get(key)!
    for (let edge of node.imports) {
      let nextState = state.get(edge.target) ?? 0
      if (nextState === 0) {
        visit(edge.target)
        continue
      }
      if (nextState !== 1) continue

      let start = stack.indexOf(edge.target)
      let cycle = stack.slice(start)
      let signature = [...cycle].sort().join('\u0000')
      if (reported.has(signature)) continue
      reported.add(signature)

      let rotated = rotateToSmallest(cycle)
      let path = [...rotated, rotated[0]].join(' -> ')
      for (let i = 0; i < rotated.length; i++) {
        let from = rotated[i]
        let to = rotated[(i + 1) % rotated.length]
        let fromNode = nodes.get(from)!
        let cycleEdge = fromNode.imports.find((candidate) => candidate.target === to)
        if (cycleEdge === undefined) continue
        findings.push({
          rule: 'circular-import',
          severity: 'warning',
          file: fromNode.source.file,
          line: cycleEdge.line,
          group: `@import "${cycleEdge.specifier}"`,
          classes: [cycleEdge.specifier],
          variant: '',
          property: null,
          message: `Circular @import: ${path}.`,
        })
      }
    }
    stack.pop()
    state.set(key, 2)
  }

  for (let key of nodes.keys()) {
    if ((state.get(key) ?? 0) === 0) visit(key)
  }
}

function collectDefinedVariables(parsed: ParsedSource[], designSystem: DesignSystem): Set<string> {
  let defined = new Set<string>()
  for (let [key] of designSystem.theme.entries()) defined.add(key)

  for (let entry of parsed) {
    for (let match of entry.masked.matchAll(/(--[A-Za-z0-9_-]+)\s*:/g)) {
      defined.add(match[1])
    }
    for (let rule of entry.atRules) {
      if (rule.name !== 'property') continue
      let name = rule.params.trim().split(/\s+/)[0]
      if (/^--[A-Za-z0-9_-]+$/.test(name)) defined.add(name)
    }
  }
  return defined
}

function parseAtRules(source: string, lineStarts: number[]): CssAtRule[] {
  let rules: CssAtRule[] = []
  let i = 0

  while (i < source.length) {
    let char = source[i]
    if (char === '"' || char === "'") {
      i = skipString(source, i)
      continue
    }
    if (char === '@') {
      let start = i
      let nameStart = i + 1
      let nameEnd = nameStart
      while (nameEnd < source.length && /[A-Za-z0-9_-]/.test(source[nameEnd])) nameEnd++
      let name = source.slice(nameStart, nameEnd)
      let cursor = nameEnd
      let quote: string | null = null
      let parens = 0
      let brackets = 0
      while (cursor < source.length) {
        let next = source[cursor]
        if (quote !== null) {
          if (next === '\\') cursor += 2
          else {
            if (next === quote) quote = null
            cursor++
          }
          continue
        }
        if (next === '"' || next === "'") {
          quote = next
          cursor++
          continue
        }
        if (next === '(') parens++
        else if (next === ')') parens = Math.max(0, parens - 1)
        else if (next === '[') brackets++
        else if (next === ']') brackets = Math.max(0, brackets - 1)
        if (parens === 0 && brackets === 0) {
          if (next === ';') {
            rules.push({
              name,
              params: source.slice(nameEnd, cursor).trim(),
              start,
              line: lineAt(lineStarts, start),
              blockStart: null,
              blockEnd: null,
            })
            cursor++
            break
          }
          if (next === '{') {
            let blockEnd = findMatchingBrace(source, cursor)
            rules.push({
              name,
              params: source.slice(nameEnd, cursor).trim(),
              start,
              line: lineAt(lineStarts, start),
              blockStart: cursor,
              blockEnd,
            })
            cursor = blockEnd
            break
          }
        }
        cursor++
      }
      i = cursor
      continue
    }
    if (char === '{') {
      i = findMatchingBrace(source, i)
      continue
    }
    i++
  }

  return rules
}

function parseDeclarations(
  source: string,
  start: number,
  end: number,
  lineStarts: number[],
): ThemeDeclaration[] {
  let declarations: ThemeDeclaration[] = []
  let i = start

  while (i < end) {
    while (i < end && /[\s;]/.test(source[i])) i++
    if (i >= end) break

    let declarationStart = i
    if (source[i] === '@') {
      let cursor = i
      let quote: string | null = null
      let parens = 0
      while (cursor < end) {
        let char = source[cursor]
        if (quote !== null) {
          if (char === '\\') cursor += 2
          else {
            if (char === quote) quote = null
            cursor++
          }
          continue
        }
        if (char === '"' || char === "'") {
          quote = char
          cursor++
          continue
        }
        if (char === '(') parens++
        else if (char === ')') parens = Math.max(0, parens - 1)
        if (parens === 0 && char === ';') {
          cursor++
          break
        }
        if (parens === 0 && char === '{') {
          cursor = findMatchingBrace(source, cursor)
          break
        }
        cursor++
      }
      i = cursor
      continue
    }

    let colon = -1
    let quote: string | null = null
    let parens = 0
    let brackets = 0
    let cursor = i
    while (cursor < end) {
      let char = source[cursor]
      if (quote !== null) {
        if (char === '\\') cursor += 2
        else {
          if (char === quote) quote = null
          cursor++
        }
        continue
      }
      if (char === '"' || char === "'") {
        quote = char
        cursor++
        continue
      }
      if (char === '(') parens++
      else if (char === ')') parens = Math.max(0, parens - 1)
      else if (char === '[') brackets++
      else if (char === ']') brackets = Math.max(0, brackets - 1)
      if (parens === 0 && brackets === 0) {
        if (char === ':' && colon === -1) {
          colon = cursor
        } else if (char === ';' || char === '{' || char === '}') {
          break
        }
      }
      cursor++
    }

    let segmentEnd = cursor
    if (source[cursor] === '{') {
      i = findMatchingBrace(source, cursor)
      continue
    }
    i = cursor + (source[cursor] === ';' ? 1 : 0)

    if (colon === -1) continue
    let rawName = source.slice(declarationStart, colon).trim()
    if (!/^--[A-Za-z0-9_-]+$/.test(rawName)) continue
    let value = source.slice(colon + 1, segmentEnd).trim()
    let nameIndex = source.indexOf(rawName, declarationStart)
    declarations.push({
      name: rawName,
      value,
      index: nameIndex,
      line: lineAt(lineStarts, nameIndex),
    })
  }

  return declarations
}

function extractQuotedStrings(input: string): string[] {
  let values: string[] = []
  for (let match of input.matchAll(/"(\\.|[^"\\])*"|'(\\.|[^'\\])*'/g)) {
    let raw = match[0]
    values.push(raw.slice(1, -1).replace(/\\(.)/g, '$1'))
  }
  return values
}

function parseImportSpecifier(params: string): string | null {
  let value = params.trim()
  let urlMatch = value.match(/^url\(\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^)]+))\s*\)/i)
  if (urlMatch) {
    let raw = urlMatch[1] ?? urlMatch[2] ?? urlMatch[3] ?? ''
    return raw.trim().replace(/\\(.)/g, '$1')
  }
  let quoted = extractQuotedStrings(value)
  return quoted.length > 0 ? quoted[0] : null
}

function resolveSourceTarget(
  fromFile: string,
  specifier: string,
  resolvePath: (fromFile: string, specifier: string) => string,
): string {
  let globIndex = specifier.search(/[*?[{]/)
  if (globIndex === -1) return resolvePath(fromFile, specifier)
  let prefix = specifier.slice(0, globIndex)
  let slash = prefix.lastIndexOf('/')
  prefix = slash === -1 ? '.' : prefix.slice(0, slash + 1) || '/'
  return resolvePath(fromFile, prefix)
}

function resolveFileKey(fromFile: string, specifier: string): string | null {
  let clean = specifier.split(/[?#]/)[0]
  if (clean === '' || /^[a-z][a-z0-9+.-]*:/i.test(clean) || clean.startsWith('//')) return null
  let directory = fromFile.includes('/') ? fromFile.slice(0, fromFile.lastIndexOf('/')) : ''
  let combined = clean.startsWith('/') ? clean : directory ? `${directory}/${clean}` : clean
  return normalizeFileKey(combined)
}

function normalizeFileKey(file: string): string {
  let normalized = file.replace(/\\/g, '/')
  let drive = ''
  if (/^[A-Za-z]:\//.test(normalized)) {
    drive = normalized.slice(0, 2)
    normalized = normalized.slice(2)
  }
  let absolute = normalized.startsWith('/')
  let parts: string[] = []
  for (let part of normalized.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop()
      else if (!absolute) parts.push('..')
      continue
    }
    parts.push(part)
  }
  return `${drive}${absolute ? '/' : ''}${parts.join('/')}`
}

function rotateToSmallest(cycle: string[]): string[] {
  let smallestIndex = 0
  for (let i = 1; i < cycle.length; i++) {
    if (cycle[i] < cycle[smallestIndex]) smallestIndex = i
  }
  return [...cycle.slice(smallestIndex), ...cycle.slice(0, smallestIndex)]
}

function findMatchingBrace(source: string, open: number): number {
  let depth = 0
  let i = open
  while (i < source.length) {
    let char = source[i]
    if (char === '"' || char === "'") {
      i = skipString(source, i)
      continue
    }
    if (char === '{') depth++
    else if (char === '}') {
      depth--
      if (depth === 0) return i + 1
    }
    i++
  }
  return source.length
}

function skipString(source: string, start: number): number {
  let quote = source[start]
  let i = start + 1
  while (i < source.length) {
    if (source[i] === '\\') i += 2
    else if (source[i] === quote) return i + 1
    else i++
  }
  return source.length
}

function maskCssStrings(source: string): string {
  let out = source.split('')
  let i = 0
  while (i < out.length) {
    let char = out[i]
    if (char !== '"' && char !== "'") {
      i++
      continue
    }
    let quote = char
    out[i] = ' '
    i++
    while (i < out.length) {
      if (out[i] === '\\') {
        if (out[i] !== '\n' && out[i] !== '\r') out[i] = ' '
        i++
        if (i < out.length && out[i] !== '\n' && out[i] !== '\r') out[i] = ' '
        i++
        continue
      }
      let current = out[i]
      if (current === '\n' || current === '\r') {
        i++
        continue
      }
      out[i] = ' '
      i++
      if (current === quote) break
    }
  }
  return out.join('')
}

function closest(input: string, options: string[]): string | undefined {
  if (options.length === 0) return undefined
  let best = options[0]
  let bestDistance = distance(input, best)
  for (let option of options.slice(1)) {
    let next = distance(input, option)
    if (next < bestDistance) {
      best = option
      bestDistance = next
    }
  }
  return best
}

function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    let current = [i]
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    }
    previous = current
  }
  return previous[b.length]
}

const APPLY_AT_RULE = /@apply\s+([^;{}]+)/g
const TAILWIND_DIRECTIVE = /(?:^|\s)@tailwind\s+([^;]+)/g
const DEPRECATED_VARIANT = /(?:^|\s)@variant\s+[-_a-zA-Z0-9]+\s+\([^;{}]+\)\s*;/g
const INVALID_SCREEN = /(?:^|\s)@screen\s+([^\s{;]+)/g
const INVALID_VARIANTS = /(?:^|\s)@variants\s+([^{]+)/g

function analyzeDirectives(
  parsed: ParsedSource[],
  designSystem: DesignSystem,
  findings: CssFinding[],
) {
  let knownScreens: string[] | null = null
  let possibleVariants: string[] | null = null

  for (let entry of parsed) {
    let { source, lineStarts } = entry
    let masked = maskCssComments(source.source)

    for (let match of masked.matchAll(APPLY_AT_RULE)) {
      let index = match.index ?? 0
      let value = match[1]
      let contentStart = index + match[0].length - value.length
      for (let token of value.matchAll(/\S+/g)) {
        let raw = token[0]
        if (isValidUtility(designSystem, raw)) continue
        findings.push({
          rule: 'invalid-apply',
          severity: 'warning',
          file: source.file,
          line: lineAt(lineStarts, contentStart + (token.index ?? 0)),
          group: `@apply ${value.trim()}`,
          classes: [raw],
          variant: '',
          property: null,
          message: `Cannot apply unknown utility class \`${raw}\`.`,
        })
      }
    }

    let screens = knownScreens ?? (knownScreens = getKnownScreens(designSystem))
    for (let match of masked.matchAll(INVALID_SCREEN)) {
      let screen = match[1]
      if (screens.includes(screen)) continue
      let suggestion = closest(screen, screens)
      findings.push({
        rule: 'invalid-screen',
        severity: 'warning',
        file: source.file,
        line: lineAt(lineStarts, directiveIndex(match, '@screen')),
        group: `@screen ${screen}`,
        classes: [screen],
        variant: '',
        property: null,
        message: `The screen '${screen}' does not exist in your theme config.${
          suggestion ? ` Did you mean '${suggestion}'?` : ''
        }`,
        ...(suggestion ? { suggestion } : {}),
      })
    }

    let variants = possibleVariants ?? (possibleVariants = getPossibleVariantNames(designSystem))
    for (let match of masked.matchAll(INVALID_VARIANTS)) {
      let list = match[1]
      let listStart = (match.index ?? 0) + match[0].length - list.length
      for (let entry of list.matchAll(/[^,]+/g)) {
        let rawEntry = entry[0]
        let variant = rawEntry.trim()
        if (variant === '') continue
        if (designSystem.parseVariant(variant) !== null) continue
        let leading = rawEntry.length - rawEntry.trimStart().length
        let suggestion = closest(variant, variants)
        findings.push({
          rule: 'invalid-variant',
          severity: 'warning',
          file: source.file,
          line: lineAt(lineStarts, listStart + (entry.index ?? 0) + leading),
          group: `@variants ${list.trim()}`,
          classes: [variant],
          variant: '',
          property: null,
          message: `The variant '${variant}' does not exist.${
            suggestion ? ` Did you mean '${suggestion}'?` : ''
          }`,
          ...(suggestion ? { suggestion } : {}),
        })
      }
    }

    for (let match of masked.matchAll(TAILWIND_DIRECTIVE)) {
      let value = match[1].trim()
      let result = validateTailwindDirective(value)
      if (result === null) continue
      findings.push({
        rule: 'invalid-tailwind-directive',
        severity: 'warning',
        file: source.file,
        line: lineAt(lineStarts, directiveIndex(match, '@tailwind')),
        group: `@tailwind ${value}`,
        classes: [value],
        variant: '',
        property: null,
        message: result.message,
        ...(result.suggestion ? { suggestion: result.suggestion } : {}),
      })
    }

    for (let match of masked.matchAll(DEPRECATED_VARIANT)) {
      findings.push({
        rule: 'deprecated-at-rule',
        severity: 'warning',
        file: source.file,
        line: lineAt(lineStarts, directiveIndex(match, '@variant')),
        group: match[0].trim(),
        classes: ['@variant'],
        variant: '',
        property: null,
        message:
          '`@variant` is deprecated for defining custom variants. Use `@custom-variant` instead.',
        suggestion: '@custom-variant',
      })
    }
  }
}

export function maskCssComments(source: string): string {
  let out = ''
  let quote: string | null = null
  let i = 0
  while (i < source.length) {
    let char = source[i]
    if (quote !== null) {
      out += char
      i++
      if (char === '\\' && i < source.length) {
        out += source[i]
        i++
      } else if (char === quote) {
        quote = null
      }
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      out += char
      i++
      continue
    }
    if (char === '/' && source[i + 1] === '*') {
      out += '  '
      i += 2
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' || source[i] === '\r' ? source[i] : ' '
        i++
      }
      if (i < source.length) {
        out += '  '
        i += 2
      }
      continue
    }
    out += char
    i++
  }
  return out
}

function getLineStarts(source: string): number[] {
  let starts = [0]
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 10) starts.push(i + 1)
  }
  return starts
}

function lineAt(starts: number[], index: number): number {
  let low = 0
  let high = starts.length - 1
  while (low <= high) {
    let middle = (low + high) >> 1
    if (starts[middle] <= index) low = middle + 1
    else high = middle - 1
  }
  return high + 1
}

function isValidUtility(designSystem: DesignSystem, raw: string): boolean {
  try {
    let candidates = designSystem.parseCandidate(raw)
    return candidates.some((candidate) => designSystem.compileAstNodes(candidate).length > 0)
  } catch {
    return false
  }
}

function validateTailwindDirective(value: string): { message: string; suggestion?: string } | null {
  if (value === 'utilities') return null
  if (value === 'base' || value === 'preflight') {
    return {
      message: `'@tailwind ${value}' is no longer available in v4. Use '@import "tailwindcss/preflight"' instead.`,
    }
  }
  if (value === 'components' || value === 'screens' || value === 'variants') {
    return {
      message: `'@tailwind ${value}' is no longer available in v4. Use '@tailwind utilities' instead.`,
      suggestion: 'utilities',
    }
  }
  let parts = value.split(/\s+/)
  if (parts[0] === 'utilities' && parts[1]?.startsWith('source(')) return null
  return { message: `'${value}' is not a valid value.` }
}

function getKnownScreens(designSystem: DesignSystem): string[] {
  let screens: string[] = []
  for (let [key] of designSystem.theme.entries()) {
    if (key.startsWith('--breakpoint-')) screens.push(key.slice('--breakpoint-'.length))
  }
  return screens
}

function getPossibleVariantNames(designSystem: DesignSystem): string[] {
  let names: string[] = []
  for (let variant of designSystem.getVariants()) {
    if (variant.values.length === 0) {
      names.push(variant.name)
      continue
    }
    for (let value of variant.values) {
      names.push(
        value === 'DEFAULT' ? variant.name : `${variant.name}${variant.hasDash ? '-' : ''}${value}`,
      )
    }
  }
  return names
}

function directiveIndex(match: RegExpMatchArray, name: string): number {
  return (match.index ?? 0) + match[0].indexOf(name)
}
