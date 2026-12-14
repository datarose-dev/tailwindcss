import type { DesignSystem } from './types'

export interface ClassGroup {
  file: string
  line: number
  classes: string[]
}

export interface ClassToken {
  file: string
  line: number
  value: string
  group: string
}

// Matches single-quoted, double-quoted and template-literal strings. Escaped
// characters are consumed so a quote inside the string does not end it.
const QUOTED_STRING = /(['"`])((?:\\.|(?!\1)[\s\S])*)\1/g
// Matches the class list of an `@apply` at-rule in a CSS file.
const APPLY_AT_RULE = /@apply\s+([^;{}]+)/g

/**
 * Extract class groups from quoted strings. A group is kept only when it
 * contains at least two candidates that the design system can parse. This is
 * deliberately conservative: a dynamic template literal is skipped entirely.
 *
 * CSS files also expose `@apply` class lists. Each at-rule is its own group, so
 * separate `@apply` rules are never compared with one another.
 */
export function scanSource(source: string, designSystem: DesignSystem, file: string): ClassGroup[] {
  return scanSourceDetails(source, designSystem, file).groups
}

export interface ScanResult {
  groups: ClassGroup[]
  tokens: ClassToken[]
}

/**
 * Internal scanner result used by the engine for group and single-class rules.
 * `groups` matches the public `scanSource` output. `tokens` additionally keeps
 * single parseable classes and class tokens with an unknown variant prefix.
 */
export function scanSourceDetails(
  source: string,
  designSystem: DesignSystem,
  file: string,
): ScanResult {
  let groups: { index: number; line: number; classes: string[] }[] = []
  let tokenEntries: { index: number; token: ClassToken }[] = []
  let lineStarts = getLineStarts(source)
  for (let match of source.matchAll(QUOTED_STRING)) {
    let quote = match[1]
    let value = match[2]
    let index = match.index ?? 0
    if (quote === '`' && value.includes('${')) continue
    addMatch(groups, tokenEntries, {
      index,
      contentStart: index + 1,
      value,
      designSystem,
      file,
      line: lineAt(lineStarts, index),
      lineStarts,
    })
  }
  if (isCssFile(file)) {
    for (let match of source.matchAll(APPLY_AT_RULE)) {
      let index = match.index ?? 0
      let value = match[1]
      addMatch(groups, tokenEntries, {
        index,
        contentStart: index + match[0].length - value.length,
        value,
        designSystem,
        file,
        line: lineAt(lineStarts, index),
        lineStarts,
      })
    }
  }
  groups.sort((a, b) => a.index - b.index)
  tokenEntries.sort((a, b) => a.index - b.index)
  return {
    groups: groups.map((group) => ({
      file,
      line: group.line,
      classes: group.classes,
    })),
    tokens: tokenEntries.map((entry) => entry.token),
  }
}

function addMatch(
  groups: { index: number; line: number; classes: string[] }[],
  tokens: { index: number; token: ClassToken }[],
  input: {
    index: number
    contentStart: number
    value: string
    designSystem: DesignSystem
    file: string
    line: number
    lineStarts: number[]
  },
) {
  let { contentStart, value, designSystem, file, line, lineStarts } = input
  let rawTokens: { value: string; index: number }[] = []
  for (let match of value.matchAll(/\S+/g)) {
    let token = match[0]
    if (!isPlausibleToken(token, designSystem)) continue
    rawTokens.push({
      value: token,
      index: contentStart + (match.index ?? 0),
    })
  }
  let classes = rawTokens
    .map((token) => token.value)
    .filter((token) => designSystem.parseCandidate(token).length > 0)
  let group = classes.length >= 2 ? classes.join(' ') : null
  if (group !== null) {
    groups.push({ index: input.index, line, classes })
  }
  for (let token of rawTokens) {
    tokens.push({
      index: token.index,
      token: {
        file,
        line: lineAt(lineStarts, token.index),
        value: token.value,
        group: group ?? token.value,
      },
    })
  }
}

function isPlausibleToken(token: string, designSystem: DesignSystem): boolean {
  if (designSystem.parseCandidate(token).length > 0) return true
  let parts = splitCandidate(token)
  if (parts.length < 2) return false
  let base = parts[parts.length - 1]
  if (base === '') return false
  return designSystem.parseCandidate(base).length > 0
}

/**
 * Split a candidate on top-level variant separators. Colons inside arbitrary
 * values or variant arguments (`data-[a:b]:flex`) are not separators.
 */
export function splitCandidate(raw: string): string[] {
  let parts: string[] = []
  let current = ''
  let bracketDepth = 0
  let parenDepth = 0
  let quote: string | null = null
  for (let i = 0; i < raw.length; i++) {
    let char = raw[i]
    if (char === '\\') {
      current += char
      if (i + 1 < raw.length) current += raw[++i]
      continue
    }
    if (quote !== null) {
      current += char
      if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'") {
      current += char
      quote = char
      continue
    }
    if (char === '[') bracketDepth++
    else if (char === ']') bracketDepth = Math.max(0, bracketDepth - 1)
    else if (char === '(') parenDepth++
    else if (char === ')') parenDepth = Math.max(0, parenDepth - 1)
    if (char === ':' && bracketDepth === 0 && parenDepth === 0) {
      parts.push(current)
      current = ''
      continue
    }
    current += char
  }
  parts.push(current)
  return parts
}

function isCssFile(file: string): boolean {
  return /\.css$/i.test(file)
}

export function getLineStarts(source: string): number[] {
  let starts = [0]
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 10) starts.push(i + 1)
  }
  return starts
}

export function lineAt(starts: number[], index: number): number {
  let low = 0
  let high = starts.length - 1
  while (low <= high) {
    let middle = (low + high) >> 1
    if (starts[middle] <= index) low = middle + 1
    else high = middle - 1
  }
  return high + 1
}
