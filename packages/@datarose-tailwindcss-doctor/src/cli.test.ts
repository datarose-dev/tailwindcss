import fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { runCli } from './cli'

const fixtures = path.resolve(import.meta.dirname, '../fixtures')
let temporaryDirectories: string[] = []

async function run(args: string[], cwd = fixtures) {
  let stdout = ''
  let stderr = ''
  let code = await runCli(args, {
    cwd,
    stdout: (chunk) => {
      stdout += chunk
    },
    stderr: (chunk) => {
      stderr += chunk
    },
  })

  return { code, stdout, stderr }
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => fs.rm(directory, { recursive: true, force: true })),
  )
})

test('no arguments prints help', async () => {
  let result = await run([])

  expect(result.code).toBe(0)
  expect(result.stdout).toContain('tailwind-doctor check')
})

test('conflict exits 1 and reports file:line', async () => {
  let result = await run(['check', '--css', 'app.css', '--content', 'conflict.html'])

  expect(result.code).toBe(1)
  expect(result.stdout).toContain(
    'conflict.html:1 error property-conflict p-2 p-4: `p-2` and `p-4` set `padding` to different values.',
  )
})

test('clean content exits 0 with no output', async () => {
  let result = await run(['check', '--css', 'app.css', '--content', 'clean.html'])

  expect(result.code).toBe(0)
  expect(result.stdout).toBe('')
  expect(result.stderr).toBe('')
})

test('different variants exit 0', async () => {
  let result = await run(['check', '--css', 'app.css', '--content', 'variants.html'])

  expect(result.code).toBe(0)
  expect(result.stdout).toBe('')
})

test('info findings do not fail by default', async () => {
  let result = await run(['check', '--css', 'app.css', '--content', 'duplicate.html'])

  expect(result.code).toBe(0)
  expect(result.stdout).toContain('duplicate.html:1 info equivalent-duplicate p-2 p-[0.5rem]')
})

test('fail-on none exits 0 for conflicts', async () => {
  let result = await run([
    'check',
    '--css',
    'app.css',
    '--content',
    'conflict.html',
    '--fail-on',
    'none',
  ])

  expect(result.code).toBe(0)
  expect(result.stdout).toContain('property-conflict')
})

test('json output has a stable shape', async () => {
  let result = await run(['check', '--css', 'app.css', '--content', 'app.html', '--format', 'json'])

  expect(result.code).toBe(1)
  let report = JSON.parse(result.stdout)

  expect(Object.keys(report)).toEqual(['schemaVersion', 'findings', 'summary'])
  expect(report.schemaVersion).toBe(1)
  expect(report.findings).toHaveLength(2)
  expect(Object.keys(report.findings[0])).toEqual([
    'rule',
    'severity',
    'file',
    'line',
    'group',
    'classes',
    'variant',
    'property',
    'message',
  ])
  expect(report.findings[0]).toEqual({
    rule: 'property-conflict',
    severity: 'error',
    file: 'app.html',
    line: 1,
    group: 'p-2 p-4',
    classes: ['p-2', 'p-4'],
    variant: '',
    property: 'padding',
    message: '`p-2` and `p-4` set `padding` to different values.',
  })
  expect(report.findings[1]).toMatchObject({
    rule: 'equivalent-duplicate',
    severity: 'info',
    file: 'app.html',
    line: 4,
    classes: ['p-2', 'p-[0.5rem]'],
    property: null,
  })
  expect(report.summary).toEqual({ error: 1, warn: 0, info: 1, total: 2 })
})

test('config is used when flags are omitted', async () => {
  let result = await run(['check'])

  expect(result.code).toBe(1)
  expect(result.stdout).toContain('app.html:1 error property-conflict')
})

test('command line flags win over config', async () => {
  let result = await run(['check', '--content', 'clean.html'])

  expect(result.code).toBe(0)
  expect(result.stdout).toBe('')
})

test('missing css exits 2', async () => {
  let directory = await fs.mkdtemp(path.join(tmpdir(), 'tailwind-doctor-'))
  temporaryDirectories.push(directory)

  let result = await run(['check', '--content', 'clean.html'], directory)

  expect(result.code).toBe(2)
  expect(result.stderr).toContain('Missing --css')
})

test('missing content exits 2', async () => {
  let result = await run(['check', '--css', 'app.css', '--content', 'missing.html'])

  expect(result.code).toBe(2)
  expect(result.stderr).toContain('No files matched content glob')
})

test('invalid format exits 2', async () => {
  let result = await run([
    'check',
    '--css',
    'app.css',
    '--content',
    'clean.html',
    '--format',
    'xml',
  ])

  expect(result.code).toBe(2)
  expect(result.stderr).toContain('--format must be')
})

test('invalid config exits 2', async () => {
  let directory = await fs.mkdtemp(path.join(tmpdir(), 'tailwind-doctor-'))
  temporaryDirectories.push(directory)
  await fs.writeFile(path.join(directory, 'doctor.config.json'), '{ nope')

  let result = await run(['check'], directory)

  expect(result.code).toBe(2)
  expect(result.stderr).toContain('Could not parse doctor.config.json')
})
