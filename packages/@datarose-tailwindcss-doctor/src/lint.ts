import type { ClassToken } from './scanner'
import { getLineStarts, lineAt, splitCandidate } from './scanner'
import type { DesignSystem, Finding } from './types'

const APPLY_AT_RULE = /@apply\s+([^;{}]+)/g
const TAILWIND_DIRECTIVE = /(?:^|\s)@tailwind\s+([^;]+)/g
const DEPRECATED_VARIANT = /(?:^|\s)@variant\s+[-_a-zA-Z0-9]+\s+\([^;{}]+\)\s*;/g
const INVALID_SCREEN = /(?:^|\s)@screen\s+([^\s{;]+)/g
const INVALID_VARIANTS = /(?:^|\s)@variants\s+([^{]+)/g

export function analyzeLint(
  designSystem: DesignSystem,
  file: string,
  source: string,
  tokens: ClassToken[],
): Finding[] {
  let findings: Finding[] = []
  let knownScreens: string[] | null = null
  let possibleVariants: string[] | null = null
  let blocklist = designSystem.invalidCandidates

  for (let token of tokens) {
    if (blocklist?.has(token.value)) {
      findings.push({
        rule: 'used-blocklisted-class',
        severity: 'warning',
        file,
        line: token.line,
        group: token.group,
        classes: [token.value],
        variant: '',
        property: null,
        message: `The class "${token.value}" will not be generated as it has been blocklisted`,
      })
    }

    let candidates = designSystem.parseCandidate(token.value)
    if (candidates.length === 0) {
      let invalid = invalidVariantForToken(designSystem, token.value)
      if (invalid !== null) {
        let suggestion = closest(
          invalid,
          possibleVariants ?? (possibleVariants = getPossibleVariantNames(designSystem)),
        )
        findings.push({
          rule: 'invalid-variant',
          severity: 'warning',
          file,
          line: token.line,
          group: token.group,
          classes: [token.value],
          variant: '',
          property: null,
          message: `The variant '${invalid}' does not exist.${
            suggestion ? ` Did you mean '${suggestion}'?` : ''
          }`,
          ...(suggestion ? { suggestion } : {}),
        })
      }
      continue
    }

    let canonical = needsCanonicalization(token.value)
      ? canonicalizeCandidate(designSystem, token.value)
      : null
    if (canonical !== null && canonical !== token.value) {
      findings.push({
        rule: 'suggest-canonical-classes',
        severity: 'info',
        file,
        line: token.line,
        group: token.group,
        classes: [token.value],
        variant: '',
        property: null,
        message: `The class \`${token.value}\` can be written as \`${canonical}\``,
        suggestion: canonical,
      })
    }

    let order = recommendedVariantOrder(designSystem, token.value)
    if (order !== null) {
      findings.push({
        rule: 'recommended-variant-order',
        severity: 'warning',
        file,
        line: token.line,
        group: token.group,
        classes: [token.value],
        variant: '',
        property: null,
        message:
          'Variants are not in the recommended order, which may cause unexpected CSS output.',
        suggestion: order,
      })
    }
  }

  if (/\.css$/i.test(file)) {
    let masked = maskCssComments(source)
    let lineStarts = getLineStarts(source)

    for (let match of masked.matchAll(APPLY_AT_RULE)) {
      let index = match.index ?? 0
      let value = match[1]
      let contentStart = index + match[0].length - value.length
      for (let token of value.matchAll(/\S+/g)) {
        let raw = token[0]
        if (isValidUtility(designSystem, raw)) continue
        findings.push({
          rule: 'invalid-apply',
          severity: 'warning',
          file,
          line: lineAt(lineStarts, contentStart + (token.index ?? 0)),
          group: `@apply ${value.trim()}`,
          classes: [raw],
          variant: '',
          property: null,
          message: `Cannot apply unknown utility class \`${raw}\`.`,
        })
      }
    }

    let screens = knownScreens ?? (knownScreens = getKnownScreens(designSystem))
    for (let match of masked.matchAll(INVALID_SCREEN)) {
      let screen = match[1]
      if (screens.includes(screen)) continue
      let suggestion = closest(screen, screens)
      findings.push({
        rule: 'invalid-screen',
        severity: 'warning',
        file,
        line: lineAt(lineStarts, directiveIndex(match, '@screen')),
        group: `@screen ${screen}`,
        classes: [screen],
        variant: '',
        property: null,
        message: `The screen '${screen}' does not exist in your theme config.${
          suggestion ? ` Did you mean '${suggestion}'?` : ''
        }`,
        ...(suggestion ? { suggestion } : {}),
      })
    }

    let variants = possibleVariants ?? (possibleVariants = getPossibleVariantNames(designSystem))
    for (let match of masked.matchAll(INVALID_VARIANTS)) {
      let list = match[1]
      let listStart = (match.index ?? 0) + match[0].length - list.length
      for (let entry of list.matchAll(/[^,]+/g)) {
        let rawEntry = entry[0]
        let variant = rawEntry.trim()
        if (variant === '') continue
        if (designSystem.parseVariant(variant) !== null) continue
        let leading = rawEntry.length - rawEntry.trimStart().length
        let suggestion = closest(variant, variants)
        findings.push({
          rule: 'invalid-variant',
          severity: 'warning',
          file,
          line: lineAt(lineStarts, listStart + (entry.index ?? 0) + leading),
          group: `@variants ${list.trim()}`,
          classes: [variant],
          variant: '',
          property: null,
          message: `The variant '${variant}' does not exist.${
            suggestion ? ` Did you mean '${suggestion}'?` : ''
          }`,
          ...(suggestion ? { suggestion } : {}),
        })
      }
    }

    for (let match of masked.matchAll(TAILWIND_DIRECTIVE)) {
      let value = match[1].trim()
      let result = validateTailwindDirective(value)
      if (result === null) continue
      findings.push({
        rule: 'invalid-tailwind-directive',
        severity: 'warning',
        file,
        line: lineAt(lineStarts, directiveIndex(match, '@tailwind')),
        group: `@tailwind ${value}`,
        classes: [value],
        variant: '',
        property: null,
        message: result.message,
        ...(result.suggestion ? { suggestion: result.suggestion } : {}),
      })
    }

    for (let match of masked.matchAll(DEPRECATED_VARIANT)) {
      findings.push({
        rule: 'deprecated-at-rule',
        severity: 'warning',
        file,
        line: lineAt(lineStarts, directiveIndex(match, '@variant')),
        group: match[0].trim(),
        classes: ['@variant'],
        variant: '',
        property: null,
        message:
          '`@variant` is deprecated for defining custom variants. Use `@custom-variant` instead.',
        suggestion: '@custom-variant',
      })
    }
  }

  return findings
}

function invalidVariantForToken(designSystem: DesignSystem, raw: string): string | null {
  let parts = splitCandidate(raw)
  if (parts.length < 2) return null
  let base = parts[parts.length - 1]
  if (designSystem.parseCandidate(base).length === 0) return null
  for (let i = 0; i < parts.length - 1; i++) {
    let variant = i === 0 ? parts[i].replace(/^!/, '') : parts[i]
    if (variant === '' || designSystem.parseVariant(variant) === null) return variant
  }
  return null
}

function recommendedVariantOrder(designSystem: DesignSystem, raw: string): string | null {
  let parts = splitCandidate(raw)
  if (parts.length < 2) return null
  let base = parts[parts.length - 1]
  let rawVariants = parts.slice(0, -1)
  let parsed = rawVariants.map((variant) => designSystem.parseVariant(variant))
  if (parsed.some((variant) => variant === null)) return null
  let sorted = rawVariants
    .map((raw, index) => ({ raw, variant: parsed[index]! }))
    .sort((a, b) => designSystem.variants.compare(b.variant, a.variant))
  if (sorted.every((entry, index) => entry.raw === rawVariants[index])) return null
  return [...sorted.map((entry) => entry.raw), base].join(':')
}

export function needsCanonicalization(raw: string): boolean {
  if (/[\[\]()\\]/.test(raw)) return true
  let parts = splitCandidate(raw)
  let base = parts[parts.length - 1].replace(/^!/, '').replace(/!$/, '')
  if (base === 'order-none' || base === 'break-words' || base === 'overflow-ellipsis') return true
  if (/^-?(?:start|end)-/.test(base)) return true
  if (/^bg-gradient-to-(?:t|tr|r|br|b|bl|l|tl)$/.test(base)) return true
  return /^aspect-\d+\/\d+$/.test(base)
}

export function canonicalizeCandidate(designSystem: DesignSystem, raw: string): string {
  try {
    return designSystem.canonicalizeCandidates([raw], { rem: 16 })[0] ?? raw
  } catch {
    return raw
  }
}

function isValidUtility(designSystem: DesignSystem, raw: string): boolean {
  let candidates = designSystem.parseCandidate(raw)
  return candidates.some((candidate) => designSystem.compileAstNodes(candidate).length > 0)
}

function validateTailwindDirective(value: string): { message: string; suggestion?: string } | null {
  if (value === 'utilities') return null
  if (value === 'base' || value === 'preflight') {
    return {
      message: `'@tailwind ${value}' is no longer available in v4. Use '@import "tailwindcss/preflight"' instead.`,
    }
  }
  if (value === 'components' || value === 'screens' || value === 'variants') {
    return {
      message: `'@tailwind ${value}' is no longer available in v4. Use '@tailwind utilities' instead.`,
      suggestion: 'utilities',
    }
  }
  let parts = value.split(/\s+/)
  if (parts[0] === 'utilities' && parts[1]?.startsWith('source(')) return null
  return { message: `'${value}' is not a valid value.` }
}

function getKnownScreens(designSystem: DesignSystem): string[] {
  let screens: string[] = []
  for (let [key] of designSystem.theme.entries()) {
    if (key.startsWith('--breakpoint-')) screens.push(key.slice('--breakpoint-'.length))
  }
  return screens
}

function getPossibleVariantNames(designSystem: DesignSystem): string[] {
  let names: string[] = []
  for (let variant of designSystem.getVariants()) {
    if (variant.values.length === 0) {
      names.push(variant.name)
      continue
    }
    for (let value of variant.values) {
      names.push(
        value === 'DEFAULT' ? variant.name : `${variant.name}${variant.hasDash ? '-' : ''}${value}`,
      )
    }
  }
  return names
}

function closest(input: string, options: string[]): string | undefined {
  if (options.length === 0) return undefined
  let best = options[0]
  let bestDistance = distance(input, best)
  for (let option of options.slice(1)) {
    let next = distance(input, option)
    if (next < bestDistance) {
      best = option
      bestDistance = next
    }
  }
  return best
}

function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    let current = [i]
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    }
    previous = current
  }
  return previous[b.length]
}

function directiveIndex(match: RegExpMatchArray, name: string): number {
  return (match.index ?? 0) + match[0].indexOf(name)
}

export function maskCssComments(source: string): string {
  let out = ''
  let quote: string | null = null
  let i = 0
  while (i < source.length) {
    let char = source[i]
    if (quote !== null) {
      out += char
      i++
      if (char === '\\' && i < source.length) {
        out += source[i]
        i++
      } else if (char === quote) {
        quote = null
      }
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      out += char
      i++
      continue
    }
    if (char === '/' && source[i + 1] === '*') {
      out += '  '
      i += 2
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' || source[i] === '\r' ? source[i] : ' '
        i++
      }
      if (i < source.length) {
        out += '  '
        i += 2
      }
      continue
    }
    out += char
    i++
  }
  return out
}
