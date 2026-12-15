import { __unstable__loadDesignSystem } from 'tailwindcss'
import { beforeAll, describe, expect, test } from 'vitest'
import { analyzeCss, isCssFile, type CssFinding, type DesignSystem } from '../src/css'

let designSystem: DesignSystem

beforeAll(async () => {
  designSystem = await __unstable__loadDesignSystem(`
    @tailwind utilities;
    @theme {
      --spacing: 0.25rem;
      --color-brand: red;
      --color-used: blue;
      --color-bg: white;
      --breakpoint-sm: 40rem;
      --breakpoint-md: 48rem;
    }
  `)
})

function css(
  source: string,
  file = 'app.css',
  extraSources: Array<{ file: string; source: string }> = [],
  usedVariables: Set<string> = new Set(),
  options: Parameters<typeof analyzeCss>[3] = {},
): CssFinding[] {
  return analyzeCss(designSystem, [{ file, source }, ...extraSources], usedVariables, options)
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

  test('marks theme tokens used by caller-provided compiled classes', () => {
    let findings = css(
      '@theme {\n  --color-used: blue;\n}',
      'app.css',
      [],
      new Set(['--color-used']),
    )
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
      new Set(),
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

  test('ignores non-CSS sources and detects CSS files case-insensitively', () => {
    expect(isCssFile('app.css')).toBe(true)
    expect(isCssFile('APP.CSS')).toBe(true)
    expect(isCssFile('app.ts')).toBe(false)
    expect(css('@tailwind bogus;', 'app.ts')).toEqual([])
    expect(analyzeCss(designSystem, [{ file: 'app.ts', source: '@tailwind bogus;' }])).toEqual([])
  })
})

describe('CSS directive diagnostics', () => {
  test('invalid-apply reports unknown @apply utilities', () => {
    let findings = css('.test { @apply p-2 this-class-does-not-exist; }')
    expect(findings).toEqual([
      expect.objectContaining({
        rule: 'invalid-apply',
        severity: 'warning',
        file: 'app.css',
        line: 1,
        classes: ['this-class-does-not-exist'],
      }),
    ])
  })

  test('invalid-apply ignores valid @apply utilities', () => {
    expect(css('.test { @apply p-2 uppercase; }')).toEqual([])
  })

  test('invalid-tailwind-directive reports v3 directives', () => {
    let findings = css(
      [
        '@tailwind base;',
        '@tailwind preflight;',
        '@tailwind components;',
        '@tailwind screens;',
        '@tailwind variants;',
      ].join('\n'),
    )
    expect(findings.map((finding) => finding.rule)).toEqual([
      'invalid-tailwind-directive',
      'invalid-tailwind-directive',
      'invalid-tailwind-directive',
      'invalid-tailwind-directive',
      'invalid-tailwind-directive',
    ])
    expect(findings.map((finding) => finding.line)).toEqual([1, 2, 3, 4, 5])
    expect(findings.map((finding) => finding.message)).toEqual([
      `'@tailwind base' is no longer available in v4. Use '@import "tailwindcss/preflight"' instead.`,
      `'@tailwind preflight' is no longer available in v4. Use '@import "tailwindcss/preflight"' instead.`,
      `'@tailwind components' is no longer available in v4. Use '@tailwind utilities' instead.`,
      `'@tailwind screens' is no longer available in v4. Use '@tailwind utilities' instead.`,
      `'@tailwind variants' is no longer available in v4. Use '@tailwind utilities' instead.`,
    ])
    expect(findings.map((finding) => finding.suggestion)).toEqual([
      undefined,
      undefined,
      'utilities',
      'utilities',
      'utilities',
    ])
  })

  test('invalid-tailwind-directive allows valid values', () => {
    expect(css('@tailwind utilities;\n@tailwind utilities source(none);')).toEqual([])
  })

  test('invalid-tailwind-directive reports unknown values', () => {
    expect(css('@tailwind bogus;')[0]).toMatchObject({
      rule: 'invalid-tailwind-directive',
      message: `'bogus' is not a valid value.`,
    })
  })

  test('deprecated-at-rule reports @variant definitions', () => {
    let findings = css('@variant hocus (&:hover, &:focus);')
    expect(findings).toEqual([
      expect.objectContaining({
        rule: 'deprecated-at-rule',
        severity: 'warning',
        line: 1,
        message:
          '`@variant` is deprecated for defining custom variants. Use `@custom-variant` instead.',
        suggestion: '@custom-variant',
      }),
    ])
  })

  test('deprecated-at-rule allows @variant blocks', () => {
    expect(
      css(
        [
          '.foo {',
          '  @variant hover { color: red; }',
          '  @variant focus, disabled { color: green; }',
          '}',
        ].join('\n'),
      ),
    ).toEqual([])
  })

  test('invalid-screen reports unknown @screen names with suggestion', () => {
    let findings = css('@screen small { .a { color: red; } }')
    expect(findings).toEqual([
      expect.objectContaining({
        rule: 'invalid-screen',
        line: 1,
        classes: ['small'],
        message: `The screen 'small' does not exist in your theme config. Did you mean 'sm'?`,
        suggestion: 'sm',
      }),
    ])
  })

  test('invalid-screen accepts theme breakpoints', () => {
    expect(css('@screen sm { .a { color: red; } }\n@screen md { .b { color: blue; } }')).toEqual([])
  })

  test('invalid-variant reports unknown @variants entries', () => {
    let findings = css('@variants hoover { .a { color: red; } }')
    expect(findings).toEqual([
      expect.objectContaining({
        rule: 'invalid-variant',
        line: 1,
        classes: ['hoover'],
        message: `The variant 'hoover' does not exist. Did you mean 'hover'?`,
        suggestion: 'hover',
      }),
    ])
  })

  test('invalid-variant accepts valid variants', () => {
    expect(css('@variants hover, sm { .a { color: red; } }')).toEqual([])
  })

  test('CSS comments do not produce directive findings', () => {
    expect(
      css(
        [
          '/* @tailwind bogus; */',
          '.a {',
          '  /* @apply unknown; */',
          '  /* @screen small { color: red; } */',
          '  color: red;',
          '}',
        ].join('\n'),
      ),
    ).toEqual([])
  })
})
