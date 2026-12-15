import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { __unstable__loadDesignSystem } from 'tailwindcss'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import { analyzeSources, createDoctorReporter, type DesignSystem, type Finding } from './index'

let designSystem: DesignSystem
let tempDirs: string[] = []

beforeAll(async () => {
  designSystem = await __unstable__loadDesignSystem(`
    @tailwind utilities;
    @theme {
      --spacing: 0.25rem;
      --color-brand: red;
      --color-used: blue;
      --color-bg: white;
    }
  `)
})

afterEach(async () => {
  await Promise.all(tempDirs.map((dir) => fs.rm(dir, { recursive: true, force: true })))
  tempDirs = []
})

function css(
  source: string,
  file = 'app.css',
  extraSources: Array<{ file: string; source: string }> = [],
  options: Parameters<typeof analyzeSources>[2] = {},
): Finding[] {
  return analyzeSources(designSystem, [{ file, source }, ...extraSources], options)
}

describe('theme token diagnostics', () => {
  test('reports unused @theme tokens and ignores tokens referenced from CSS', () => {
    let findings = css(
      [
        '@theme {',
        '  --color-ghost: red;',
        '  --color-brand: red;',
        '}',
        '.a { color: var(--color-brand); }',
      ].join('\n'),
    )
    expect(findings).toEqual([
      expect.objectContaining({
        rule: 'unused-theme-token',
        severity: 'info',
        file: 'app.css',
        line: 2,
        classes: ['--color-ghost'],
      }),
    ])
  })

  test('marks theme tokens used by compiled utility classes', () => {
    let findings = css('@theme {\n  --color-used: blue;\n}', 'app.css', [
      { file: 'index.html', source: '<div class="bg-used"></div>' },
    ])
    expect(findings).toEqual([])
  })

  test('does not flag inline @theme tokens as unused', () => {
    let findings = css(':root { --bg: white; }\n@theme inline {\n  --color-bg: var(--bg);\n}')
    expect(findings.filter((finding) => finding.rule === 'unused-theme-token')).toEqual([])
  })

  test('reports duplicate @theme tokens with the first location', () => {
    let findings = css(
      ['@theme {', '  --color-brand: red;', '}', '@theme {', '  --color-brand: blue;', '}'].join(
        '\n',
      ),
    )
    expect(findings).toContainEqual(
      expect.objectContaining({
        rule: 'duplicate-theme-token',
        severity: 'warning',
        file: 'app.css',
        line: 5,
        classes: ['--color-brand'],
        message: 'Theme token `--color-brand` is already defined at app.css:2.',
      }),
    )
  })

  test('ignores default @theme declarations for token diagnostics', () => {
    let findings = css(
      [
        '@theme default {',
        '  --color-brand: red;',
        '}',
        '@theme {',
        '  --color-brand: blue;',
        '}',
        '.a { color: var(--color-brand); }',
      ].join('\n'),
    )
    expect(
      findings.filter(
        (finding) =>
          finding.rule === 'duplicate-theme-token' || finding.rule === 'unused-theme-token',
      ),
    ).toEqual([])
  })

  test('reports undefined var() and theme() references', () => {
    let findings = css(
      [
        '.a {',
        '  --local: green;',
        '  color: var(--local);',
        '  background: var(--color-brnad);',
        '  border-color: var(--color-missing, red);',
        '  outline-color: var(--color-missing);',
        '  accent-color: var(color);',
        '  fill: theme(--color-missing);',
        '}',
      ].join('\n'),
    )
    expect(findings.map((finding) => [finding.rule, finding.line])).toEqual([
      ['undefined-css-variable', 4],
      ['undefined-css-variable', 6],
      ['undefined-css-variable', 7],
      ['undefined-css-variable', 8],
    ])
    expect(findings.map((finding) => finding.classes)).toEqual([
      ['--color-brnad'],
      ['--color-missing'],
      ['color'],
      ['--color-missing'],
    ])
    expect(findings[0].suggestion).toBe('--color-brand')
  })

  test('allows known theme variables and @property declarations', () => {
    let findings = css(
      [
        '@property --accent {',
        '  syntax: "<color>";',
        '  inherits: false;',
        '  initial-value: red;',
        '}',
        '.a {',
        '  color: var(--color-brand);',
        '  fill: var(--accent);',
        '  stroke: var(--tw-ring-color);',
        '}',
      ].join('\n'),
    )
    expect(findings).toEqual([])
  })
})

describe('CSS graph diagnostics', () => {
  test('reports missing @source paths when path resolution is available', () => {
    let findings = css(
      ['@source "./exists";', '@source "./missing";', '@source "./src/**/*.tsx";'].join('\n'),
      'app.css',
      [],
      {
        resolvePath: (fromFile, specifier) => {
          expect(fromFile).toBe('app.css')
          return `/project/${specifier.replace(/^\.\//, '').replace(/\/$/, '')}`
        },
        exists: (file) => ['/project/exists', '/project/src'].includes(file),
      },
    )
    expect(findings).toEqual([
      expect.objectContaining({
        rule: 'missing-source-path',
        file: 'app.css',
        line: 2,
        classes: ['./missing'],
      }),
    ])
  })

  test('reports empty inline @source globs', () => {
    let findings = css(
      ['@source inline("");', '@source inline("  ");', '@source inline("p-2");'].join('\n'),
    )
    expect(findings.map((finding) => finding.rule)).toEqual([
      'empty-source-glob',
      'empty-source-glob',
    ])
    expect(findings.map((finding) => finding.line)).toEqual([1, 2])
  })

  test('reports missing @reference in CSS modules without a Tailwind import', () => {
    let findings = css('.card {\n  @apply p-2;\n}', 'Card.module.css')
    expect(findings).toEqual([
      expect.objectContaining({
        rule: 'missing-reference',
        severity: 'warning',
        file: 'Card.module.css',
        line: 2,
        classes: ['@apply'],
        suggestion: '@reference',
      }),
    ])

    expect(css('@reference "../app.css";\n.card { @apply p-2; }', 'Card.module.css')).toEqual([])
    expect(css('@import "tailwindcss";\n.card { @apply p-2; }', 'Card.module.css')).toEqual([])
    expect(css('.card { @apply p-2; }', 'app.css')).toEqual([])
  })

  test('reports circular @import chains across CSS files', () => {
    let findings = css('@import "./b.css";', 'src/a.css', [
      { file: 'src/b.css', source: '@import "./a.css";' },
    ])
    expect(findings).toEqual([
      expect.objectContaining({
        rule: 'circular-import',
        file: 'src/a.css',
        line: 1,
        message: 'Circular @import: src/a.css -> src/b.css -> src/a.css.',
      }),
      expect.objectContaining({
        rule: 'circular-import',
        file: 'src/b.css',
        line: 1,
        message: 'Circular @import: src/a.css -> src/b.css -> src/a.css.',
      }),
    ])
  })

  test('reports self imports and ignores acyclic chains', () => {
    let self = css('@import "./a.css";', 'src/a.css')
    expect(self).toEqual([
      expect.objectContaining({
        rule: 'circular-import',
        file: 'src/a.css',
        line: 1,
        message: 'Circular @import: src/a.css -> src/a.css.',
      }),
    ])

    let acyclic = css('@import "./b.css";', 'src/a.css', [
      { file: 'src/b.css', source: '@import "./c.css";' },
      { file: 'src/c.css', source: '.c { color: red; }' },
    ])
    expect(acyclic).toEqual([])
  })
})

describe('reporter CSS state', () => {
  test('updates cross-file findings and removes them when fixed', async () => {
    let dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tailwind-doctor-css-'))
    tempDirs.push(dir)
    await fs.mkdir(path.join(dir, 'src'))
    let a = path.join(dir, 'src/a.css')
    let b = path.join(dir, 'src/b.css')
    await fs.writeFile(a, '@import "./b.css";\n@theme { --color-ghost: red; }')
    await fs.writeFile(b, '@import "./a.css";')

    let findings: Finding[] = []
    let reporter = createDoctorReporter({
      designSystem,
      files: [a, b],
      cwd: dir,
      onFinding: (finding) => findings.push(finding),
    })

    await reporter.update()
    expect(findings.map((finding) => [finding.file, finding.rule])).toEqual(
      expect.arrayContaining([
        ['src/a.css', 'unused-theme-token'],
        ['src/a.css', 'circular-import'],
        ['src/b.css', 'circular-import'],
      ]),
    )

    findings = []
    await fs.writeFile(a, '@theme { --color-ghost: red; }\n.a { color: var(--color-ghost); }')
    await fs.writeFile(b, '.b { color: red; }')
    await reporter.update()
    expect(findings).toEqual([])

    await fs.writeFile(a, '@import "./b.css";')
    await fs.writeFile(b, '@import "./a.css";')
    await reporter.update()
    expect(findings.map((finding) => finding.rule)).toEqual(['circular-import', 'circular-import'])
  })
})
