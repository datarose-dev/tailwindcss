import type { DesignSystem } from './types'

export interface ClassGroup {
  file: string
  line: number
  classes: string[]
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
  let matches: { index: number; classes: string[] }[] = []
  let lineStarts = getLineStarts(source)

  for (let match of source.matchAll(QUOTED_STRING)) {
    let quote = match[1]
    let value = match[2]

    if (quote === '`' && value.includes('${')) continue

    addGroup(matches, match.index ?? 0, value, designSystem)
  }

  if (isCssFile(file)) {
    for (let match of source.matchAll(APPLY_AT_RULE)) {
      addGroup(matches, match.index ?? 0, match[1], designSystem)
    }
  }

  matches.sort((a, b) => a.index - b.index)

  return matches.map((match) => ({
    file,
    line: lineAt(lineStarts, match.index),
    classes: match.classes,
  }))
}

function addGroup(
  groups: { index: number; classes: string[] }[],
  index: number,
  value: string,
  designSystem: DesignSystem,
) {
  let classes = value
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .filter((token) => designSystem.parseCandidate(token).length > 0)

  if (classes.length < 2) return

  groups.push({ index, classes })
}

function isCssFile(file: string): boolean {
  return /\.css$/i.test(file)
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
