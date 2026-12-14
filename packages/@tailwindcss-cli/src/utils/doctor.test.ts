import type { DesignSystem, Finding } from '@datarose/tailwindcss-doctor'
import { expect, test } from 'vitest'
import { DoctorReporter } from './doctor'

const designSystem = {} as DesignSystem

function finding(file: string, line: number, classes: [string, string] = ['p-2', 'p-4']) {
  return {
    rule: 'property-conflict',
    severity: 'warning',
    file,
    line,
    group: classes.join(' '),
    classes,
    variant: '',
    property: 'padding',
    message: `\`${classes[0]}\` and \`${classes[1]}\` set \`padding\` to different values.`,
  } satisfies Finding
}

test('first run reads the scanner list and reports findings', async () => {
  let output: string[] = []
  let reads: string[] = []

  let reporter = new DoctorReporter({
    designSystem,
    files: ['a.html', 'b.html'],
    readFile: async (file) => {
      reads.push(file)
      return file
    },
    analyze: (_designSystem, sources) => sources.map((source) => finding(source.file, 1)),
    write: (chunk) => output.push(chunk),
  })

  await reporter.update()

  expect(reads).toEqual(['a.html', 'b.html'])
  expect(output.join('')).toContain('a.html:1 warning property-conflict p-2 p-4')
  expect(output.join('')).toContain('b.html:1 warning property-conflict p-2 p-4')
})

test('later runs read only changed files and do not repeat seen findings', async () => {
  let output: string[] = []
  let reads: string[] = []

  let reporter = new DoctorReporter({
    designSystem,
    files: ['a.html', 'b.html'],
    readFile: async (file) => {
      reads.push(file)
      return file
    },
    analyze: (_designSystem, sources) =>
      sources.map((source) => finding(source.file, source.source === 'a.html' ? 1 : 2)),
    write: (chunk) => output.push(chunk),
  })

  await reporter.update()
  output.length = 0
  reads.length = 0

  await reporter.update(['a.html'])
  await reporter.update(['a.html'])

  expect(reads).toEqual(['a.html', 'a.html'])
  expect(output).toEqual([])
})

test('changed files replace their earlier findings', async () => {
  let output: string[] = []
  let source = 'first'

  let reporter = new DoctorReporter({
    designSystem,
    files: ['a.html'],
    readFile: async () => source,
    analyze: (_designSystem, sources) =>
      sources.map((entry) => finding(entry.file, entry.source.length)),
    write: (chunk) => output.push(chunk),
  })

  await reporter.update()
  expect(output.join('')).toContain('a.html:5 warning property-conflict')

  output.length = 0
  source = 'second!'
  await reporter.update(['a.html'])

  expect(output.join('')).toContain('a.html:7 warning property-conflict')
  expect(output.join('')).not.toContain('a.html:5 warning property-conflict')
})

test('deleted files clear their findings and can be reported again', async () => {
  let output: string[] = []
  let deleted = false

  let reporter = new DoctorReporter({
    designSystem,
    files: ['a.html'],
    readFile: async () => {
      if (deleted) {
        throw Object.assign(new Error('missing'), { code: 'ENOENT' })
      }
      return 'source'
    },
    analyze: (_designSystem, sources) => sources.map((source) => finding(source.file, 1)),
    write: (chunk) => output.push(chunk),
  })

  await reporter.update()
  output.length = 0
  deleted = true
  await reporter.update(['a.html'])
  expect(output).toEqual([])

  deleted = false
  await reporter.update(['a.html'])
  expect(output.join('')).toContain('a.html:1 warning property-conflict')
})

test('read and analysis errors are reported without throwing', async () => {
  let output: string[] = []

  let reporter = new DoctorReporter({
    designSystem,
    files: ['unreadable.html', 'unanalyzable.html'],
    readFile: async (file) => {
      if (file === 'unreadable.html') throw new Error('permission denied')
      return 'source'
    },
    analyze: () => {
      throw new Error('broken analyzer')
    },
    write: (chunk) => output.push(chunk),
  })

  await expect(reporter.update()).resolves.toBeUndefined()

  expect(output.join('')).toContain('tailwindcss: doctor: could not read unreadable.html')
  expect(output.join('')).toContain('tailwindcss: doctor: could not analyze unanalyzable.html')
})
