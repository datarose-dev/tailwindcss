import { readFileSync } from 'node:fs'
import { __unstable__loadDesignSystem } from 'tailwindcss'
import { beforeAll, describe, expect, test } from 'vitest'
import { analyzeSources } from './index'
import type { DesignSystem, Finding } from './types'

interface CssConflictFixture {
  code: string
  language?: string
  expected: Array<{
    className: { className: string }
    otherClassNames: Array<{ className: string }>
  }>
}

const CSS_CONFLICT_FIXTURES = [
  'simple',
  'variants-positive',
  'variants-negative',
  'css',
  'css-multi-rule',
  'css-multi-prop',
] as const

let designSystem: DesignSystem

beforeAll(async () => {
  designSystem = await __unstable__loadDesignSystem(
    readFileSync(new URL('./__fixtures__/css-conflict/design-system.css', import.meta.url), 'utf8'),
  )
})

function loadFixture(name: string): CssConflictFixture {
  return JSON.parse(
    readFileSync(new URL(`./__fixtures__/css-conflict/${name}.json`, import.meta.url), 'utf8'),
  )
}

function checkFixture(name: string) {
  let fixture = loadFixture(name)
  let extension = fixture.language === 'css' ? 'css' : 'html'
  let findings = analyzeSources(designSystem, [
    { file: `${name}.${extension}`, source: fixture.code },
  ])

  expect(findings.filter((finding) => finding.rule !== 'property-conflict')).toEqual([])
  expect(findings.every((finding) => finding.severity === 'warning')).toBe(true)
  expect(conflictPairs(findings)).toEqual(expectedConflictPairs(fixture))
}

function conflictPairs(findings: Finding[]): string[] {
  return findings.map((finding) => sortedPair(finding.classes)).sort()
}

function expectedConflictPairs(fixture: CssConflictFixture): string[] {
  let pairs = new Map<string, string[]>()

  for (let diagnostic of fixture.expected) {
    for (let other of diagnostic.otherClassNames) {
      let pair = [diagnostic.className.className, other.className]
      pairs.set(pair.sort().join('\0'), pair)
    }
  }

  return [...pairs.values()].map(sortedPair).sort()
}

function sortedPair(classes: string[]): string {
  return [...classes].sort().join(' ')
}

describe('IntelliSense cssConflict parity', () => {
  for (let name of CSS_CONFLICT_FIXTURES) {
    test(name, () => checkFixture(name))
  }
})

describe('known scanner gaps', () => {
  // The quoted-string scanner reads each JSX string literal separately, so it
  // does not join `'a' + 'b'` into one class list. IntelliSense resolves the
  // concatenation before looking for conflicts.
  test.skip('jsx-concat-positive', () => checkFixture('jsx-concat-positive'))

  test.skip('jsx-concat-negative', () => checkFixture('jsx-concat-negative'))

  // `@apply` scanning is limited to .css files. Vue and Sass block structure is
  // not parsed, so `<style lang="sass">` is out of scope for this scanner.
  test.skip('vue-style-lang-sass', () => checkFixture('vue-style-lang-sass'))
})
