import { __unstable__loadDesignSystem } from 'tailwindcss'
import { beforeAll, expect, test } from 'vitest'
import { analyzeGroups } from './engine'
import { analyzeSources } from './index'
import { scanSource } from './scanner'
import type { DesignSystem } from './types'

let designSystem: DesignSystem

beforeAll(async () => {
  designSystem = await __unstable__loadDesignSystem(`
    @tailwind utilities;
    @theme {
      --spacing: 0.25rem;
      --text-sm: 0.875rem;
      --text-sm--line-height: 1.25rem;
    }
  `)
})

function analyze(source: string) {
  return analyzeGroups(designSystem, scanSource(source, designSystem, 'app.html'))
}

test('p-2 p-4 is one property conflict', () => {
  let findings = analyze('<div class="p-2 p-4"></div>')

  expect(findings).toHaveLength(1)
  expect(findings[0]).toMatchObject({
    rule: 'property-conflict',
    severity: 'warning',
    file: 'app.html',
    line: 1,
    group: 'p-2 p-4',
    classes: ['p-2', 'p-4'],
    variant: '',
    property: 'padding',
  })
})

test('different variants do not conflict', () => {
  expect(analyze('<div class="hover:p-2 p-4"></div>')).toEqual([])
})

test('the same variant does conflict', () => {
  let findings = analyze('<div class="hover:p-2 hover:p-4"></div>')

  expect(findings).toHaveLength(1)
  expect(findings[0]).toMatchObject({ rule: 'property-conflict', variant: 'hover:' })
})

test('different properties do not conflict', () => {
  expect(analyze('<div class="p-2 text-sm"></div>')).toEqual([])
})

test('shorthand overlap is not reported', () => {
  expect(analyze('<div class="p-2 pt-4"></div>')).toEqual([])
})

test('p-2 p-[0.5rem] is an equivalent duplicate', () => {
  let findings = analyze('<div class="p-2 p-[0.5rem]"></div>')

  expect(findings).toHaveLength(1)
  expect(findings[0]).toMatchObject({
    rule: 'equivalent-duplicate',
    severity: 'info',
    classes: ['p-2', 'p-[0.5rem]'],
    property: null,
  })
})

test('classes in separate groups are not compared', () => {
  expect(analyze('<div class="p-2"></div>\n<div class="p-4"></div>')).toEqual([])
})

test('findings keep the source line', () => {
  let findings = analyze('<div>\n  <span class="p-2 p-4"></span>\n</div>')

  expect(findings).toHaveLength(1)
  expect(findings[0].line).toBe(2)
})

test('static templates are scanned and dynamic templates are skipped', () => {
  let source = [
    '<div class="p-2 p-4"></div>',
    "<div class='p-2 text-sm'></div>",
    '<div class={`p-2 p-4`}></div>',
    '<div class={`p-2 ${size} p-4`}></div>',
    '<div class="p-2"></div>',
  ].join('\n')

  let groups = scanSource(source, designSystem, 'app.html')

  expect(groups).toEqual([
    { file: 'app.html', line: 1, classes: ['p-2', 'p-4'] },
    { file: 'app.html', line: 2, classes: ['p-2', 'text-sm'] },
    { file: 'app.html', line: 3, classes: ['p-2', 'p-4'] },
  ])
})

test('analyzeSources scans already-read sources', () => {
  let findings = analyzeSources(designSystem, [
    { file: 'app.html', source: '<div class="p-2 p-4"></div>' },
    { file: 'clean.html', source: '<div class="p-2 text-sm"></div>' },
  ])

  expect(findings).toHaveLength(1)
  expect(findings[0]).toMatchObject({ file: 'app.html', rule: 'property-conflict' })
})
