import { __unstable__loadDesignSystem } from 'tailwindcss'
import { beforeAll, describe, expect, test } from 'vitest'
import { analyzeSources, type DesignSystem, type Finding } from './index'

let designSystem: DesignSystem
let blocklistedDesignSystem: DesignSystem

beforeAll(async () => {
  designSystem = await __unstable__loadDesignSystem(`
    @tailwind utilities;
    @theme {
      --spacing: 0.25rem;
      --breakpoint-sm: 40rem;
      --breakpoint-md: 48rem;
    }
  `)
  blocklistedDesignSystem = await __unstable__loadDesignSystem(`
    @tailwind utilities;
    @theme {
      --spacing: 0.25rem;
    }
    @source not inline("{,hover:}flex");
  `)
})

function lint(source: string, file = 'app.html', ds = designSystem): Finding[] {
  return analyzeSources(ds, [{ file, source }]).filter(
    (finding) => finding.rule !== 'property-conflict' && finding.rule !== 'equivalent-duplicate',
  )
}

describe('IntelliSense lint parity', () => {
  test('invalid-apply reports unknown @apply utilities', () => {
    let findings = lint('.test { @apply p-2 this-class-does-not-exist; }', 'app.css')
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
    expect(lint('.test { @apply p-2 uppercase; }', 'app.css')).toEqual([])
  })

  test('invalid-tailwind-directive reports v3 directives', () => {
    let findings = lint(
      [
        '@tailwind base;',
        '@tailwind preflight;',
        '@tailwind components;',
        '@tailwind screens;',
        '@tailwind variants;',
      ].join('\n'),
      'app.css',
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
    expect(lint('@tailwind utilities;\n@tailwind utilities source(none);', 'app.css')).toEqual([])
  })

  test('invalid-tailwind-directive reports unknown values', () => {
    expect(lint('@tailwind bogus;', 'app.css')[0]).toMatchObject({
      rule: 'invalid-tailwind-directive',
      message: `'bogus' is not a valid value.`,
    })
  })

  test('deprecated-at-rule reports @variant definitions', () => {
    let findings = lint('@variant hocus (&:hover, &:focus);', 'app.css')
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
      lint(
        [
          '.foo {',
          '  @variant hover { color: red; }',
          '  @variant focus, disabled { color: green; }',
          '}',
        ].join('\n'),
        'app.css',
      ),
    ).toEqual([])
  })

  test('invalid-screen reports unknown @screen names with suggestion', () => {
    let findings = lint('@screen small { .a { color: red; } }', 'app.css')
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
    expect(
      lint('@screen sm { .a { color: red; } }\n@screen md { .b { color: blue; } }', 'app.css'),
    ).toEqual([])
  })

  test('invalid-variant reports unknown @variants entries', () => {
    let findings = lint('@variants hoover { .a { color: red; } }', 'app.css')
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

  test('invalid-variant reports unknown class prefixes', () => {
    let findings = lint('<div class="hoover:flex"></div>')
    expect(findings).toEqual([
      expect.objectContaining({
        rule: 'invalid-variant',
        line: 1,
        classes: ['hoover:flex'],
        message: `The variant 'hoover' does not exist. Did you mean 'hover'?`,
        suggestion: 'hover',
      }),
    ])
  })

  test('invalid-variant accepts valid and arbitrary variants', () => {
    let findings = lint('<div class="hover:flex sm:flex data-[state=open]:flex [&>*]:flex"></div>')
    expect(findings.filter((finding) => finding.rule === 'invalid-variant')).toEqual([])
  })

  test('used-blocklisted-class reports blocklisted classes', () => {
    let findings = lint(
      '<div class="flex underline hover:flex"></div>',
      'app.html',
      blocklistedDesignSystem,
    )
    expect(findings).toEqual([
      expect.objectContaining({
        rule: 'used-blocklisted-class',
        severity: 'warning',
        line: 1,
        classes: ['flex'],
        message: 'The class "flex" will not be generated as it has been blocklisted',
      }),
      expect.objectContaining({
        rule: 'used-blocklisted-class',
        severity: 'warning',
        line: 1,
        classes: ['hover:flex'],
        message: 'The class "hover:flex" will not be generated as it has been blocklisted',
      }),
    ])
  })

  test('suggest-canonical-classes reports non-canonical classes', () => {
    let findings = lint('<div class="[@media_print]:flex [color:red]/50 mt-[16px]"></div>')
    expect(findings.map((finding) => finding.message)).toEqual([
      'The class `[@media_print]:flex` can be written as `print:flex`',
      'The class `[color:red]/50` can be written as `text-[red]/50`',
      'The class `mt-[16px]` can be written as `mt-4`',
    ])
    expect(findings.map((finding) => finding.suggestion)).toEqual([
      'print:flex',
      'text-[red]/50',
      'mt-4',
    ])
    expect(findings.every((finding) => finding.severity === 'info')).toBe(true)
  })

  test('suggest-canonical-classes ignores canonical classes', () => {
    expect(lint('<div class="mt-4 flex"></div>')).toEqual([])
  })

  test('recommended-variant-order reports reversed variants', () => {
    let findings = lint('<div class="hover:focus:uppercase"></div>')
    expect(findings).toEqual([
      expect.objectContaining({
        rule: 'recommended-variant-order',
        severity: 'warning',
        line: 1,
        classes: ['hover:focus:uppercase'],
        suggestion: 'focus:hover:uppercase',
        message:
          'Variants are not in the recommended order, which may cause unexpected CSS output.',
      }),
    ])
  })

  test('recommended-variant-order accepts recommended order', () => {
    expect(lint('<div class="focus:hover:uppercase"></div>')).toEqual([])
  })

  test('CSS comments do not produce directive findings', () => {
    expect(
      lint('/* @tailwind base; @screen small; @variant hocus (x); @apply unknown */', 'app.css'),
    ).toEqual([])
  })

  test('directive rules only run for CSS files', () => {
    expect(lint('<div>@tailwind base; @screen small</div>', 'app.html')).toEqual([])
  })
})
