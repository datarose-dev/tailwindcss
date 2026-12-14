import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { createDoctorReporter, type DesignSystem, type Finding } from './index'

const designSystem = {} as DesignSystem

let dir: string

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tailwind-doctor-'))
})

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true })
})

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

function statFile(file: string) {
  return fs.stat(file).then((stats) => ({ mtimeMs: stats.mtimeMs, size: stats.size }))
}

test('reads only files whose mtime or size changed', async () => {
  await fs.writeFile(path.join(dir, 'a.html'), 'a')
  await fs.writeFile(path.join(dir, 'b.html'), 'bb')
  let fileA = path.join(dir, 'a.html')
  let fileB = path.join(dir, 'b.html')

  let reads: string[] = []
  let findings: Finding[] = []

  let reporter = createDoctorReporter({
    designSystem,
    files: [fileA, fileB],
    cwd: dir,
    statFile,
    readFile: async (file) => {
      reads.push(file)
      return fs.readFile(file, 'utf8')
    },
    analyze: (_designSystem, sources) =>
      sources.map((source) => finding(source.file, source.source.length)),
    onFinding: (entry) => findings.push(entry),
  })

  await reporter.update()
  expect(reads).toEqual([fileA, fileB])
  expect(findings.map((entry) => entry.line)).toEqual([1, 2])

  reads = []
  findings = []
  await reporter.update()
  expect(reads).toEqual([])
  expect(findings).toEqual([])

  await fs.writeFile(path.join(dir, 'a.html'), 'aaa')
  await reporter.update()
  expect(reads).toEqual([fileA])
  expect(findings.map((entry) => entry.line)).toEqual([3])
})

test('deduplicates unchanged findings and replaces findings on re-analysis', async () => {
  let file = path.join(dir, 'a.html')
  await fs.writeFile(file, 'one')

  let findings: Finding[] = []

  let reporter = createDoctorReporter({
    designSystem,
    files: [file],
    cwd: dir,
    statFile,
    analyze: (_designSystem, sources) =>
      sources.map((source) => finding(source.file, source.source.length)),
    onFinding: (entry) => findings.push(entry),
  })

  await reporter.update()
  expect(findings.map((entry) => entry.line)).toEqual([3])

  findings = []
  await fs.writeFile(file, 'two')
  await reporter.update()
  expect(findings).toEqual([])

  await fs.writeFile(file, 'three')
  await reporter.update()
  expect(findings.map((entry) => entry.line)).toEqual([5])

  findings = []
  await fs.writeFile(file, 'one')
  await reporter.update()
  expect(findings.map((entry) => entry.line)).toEqual([3])
})

test('drops deleted files and reports them again when they return', async () => {
  let file = path.join(dir, 'a.html')
  await fs.writeFile(file, 'source')

  let findings: Finding[] = []

  let reporter = createDoctorReporter({
    designSystem,
    files: [file],
    cwd: dir,
    statFile,
    analyze: (_designSystem, sources) => sources.map((source) => finding(source.file, 1)),
    onFinding: (entry) => findings.push(entry),
  })

  await reporter.update()
  expect(findings).toHaveLength(1)

  findings = []
  await fs.rm(file)
  await expect(reporter.update()).resolves.toBeUndefined()
  expect(findings).toEqual([])

  await fs.writeFile(file, 'source')
  await reporter.update()
  expect(findings).toHaveLength(1)
})

test('swallows read and analysis errors', async () => {
  let errors: string[] = []

  let reporter = createDoctorReporter({
    designSystem,
    files: ['unreadable.html', 'unanalyzable.html'],
    cwd: dir,
    readFile: async (file) => {
      if (file === 'unreadable.html') throw new Error('permission denied')
      return 'source'
    },
    analyze: () => {
      throw new Error('broken analyzer')
    },
    onFinding: () => {},
    onError: (message) => errors.push(message),
  })

  await expect(reporter.update()).resolves.toBeUndefined()

  expect(errors).toEqual([
    'could not read unreadable.html: permission denied',
    'could not analyze unanalyzable.html: broken analyzer',
  ])
})
