import type { DesignSystem } from './design-system'

export interface ClassGroup {
  file: string
  line: number
  classes: string[]
}

// Matches single-quoted, double-quoted and template-literal strings. Escaped
// characters are consumed so a quote inside the string does not end it.
const QUOTED_STRING = /(['"`])((?:\\.|(?!\1)[\s\S])*)\1/g

/**
 * Extract class groups from quoted strings. A group is kept only when it
 * contains at least two candidates that the design system can parse. This is
 * deliberately conservative: a dynamic template literal is skipped entirely.
 */
export function scanSource(source: string, designSystem: DesignSystem, file: string): ClassGroup[] {
  let groups: ClassGroup[] = []
  let lineStarts = getLineStarts(source)

  for (let match of source.matchAll(QUOTED_STRING)) {
    let quote = match[1]
    let value = match[2]

    if (quote === '`' && value.includes('${')) continue

    let classes = value
      .split(/\s+/)
      .filter((token) => token.length > 0)
      .filter((token) => designSystem.parseCandidate(token).length > 0)

    if (classes.length < 2) continue

    groups.push({
      file,
      line: lineAt(lineStarts, match.index ?? 0),
      classes,
    })
  }

  return groups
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
