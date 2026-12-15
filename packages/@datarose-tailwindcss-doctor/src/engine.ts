import { analyzeCss, type CssAnalyzeOptions } from './css'
import { analyzeLint, canonicalizeCandidate, needsCanonicalization } from './lint'
import { scanSourceDetails, type ClassGroup, type ClassToken } from './scanner'
import type { DesignSystem, Finding } from './types'

export interface Source {
  file: string
  source: string
}

export interface AnalyzeOptions extends CssAnalyzeOptions {}

export interface SourceAnalysis {
  findings: Finding[]
  usedVariables: Set<string>
}

/**
 * Analyze already-read sources with an existing design system.
 *
 * Integrations own discovery and reading. This function only scans class
 * groups, class tokens and CSS source text, so files are never globbed here.
 * Optional callbacks let integrations resolve and check CSS `@source` paths.
 */
export function analyzeSources(
  designSystem: DesignSystem,
  sources: Source[],
  options: AnalyzeOptions = {},
): Finding[] {
  let findings: Finding[] = []
  let usedVariables = new Set<string>()
  let sourceFindings: Finding[] = []
  for (let source of sources) {
    let result = analyzeSource(designSystem, source)
    sourceFindings.push(...result.findings)
    for (let variable of result.usedVariables) usedVariables.add(variable)
  }
  findings.push(...sourceFindings)
  findings.push(...analyzeCss(designSystem, sources, usedVariables, options))
  sortFindings(findings)
  return findings
}

/**
 * Analyze one already-read source. Used by the stateful reporter so unchanged
 * class files are not scanned again on every rebuild.
 */
export function analyzeSource(designSystem: DesignSystem, source: Source): SourceAnalysis {
  let scan = scanSourceDetails(source.source, designSystem, source.file)
  let findings = analyzeLint(designSystem, source.file, source.source, scan.tokens)
  findings.push(...analyzeGroups(designSystem, scan.groups))
  sortFindings(findings)
  return {
    findings,
    usedVariables: collectUsedVariables(designSystem, scan.tokens),
  }
}

function collectUsedVariables(designSystem: DesignSystem, tokens: ClassToken[]): Set<string> {
  let variables = new Set<string>()
  let seen = new Set<string>()
  for (let token of tokens) {
    if (seen.has(token.value)) continue
    seen.add(token.value)
    for (let candidate of designSystem.parseCandidate(token.value)) {
      let ast = designSystem.compileAstNodes(candidate)
      if (ast.length === 0) continue
      let declarations = collectDeclarations(ast.map((entry) => entry.node))
      for (let values of declarations.values()) {
        for (let value of values) {
          for (let match of value.matchAll(/(?<![A-Za-z0-9_-])var\(\s*(--[A-Za-z0-9_-]+)/g)) {
            variables.add(match[1])
          }
        }
      }
    }
  }
  return variables
}

type Candidate = ReturnType<DesignSystem['parseCandidate']>[number]
type AstNode = ReturnType<DesignSystem['compileAstNodes']>[number]['node']

interface ParsedClass {
  raw: string
  variant: string
  variantSignature: string
  declarations: Map<string, string[]>
}

export function analyzeGroups(designSystem: DesignSystem, groups: ClassGroup[]): Finding[] {
  let findings: Finding[] = []

  for (let group of groups) {
    let parsed = group.classes
      .map((raw) => parseClass(designSystem, raw))
      .filter((value): value is ParsedClass => value !== null)

    for (let i = 0; i < parsed.length; i++) {
      for (let j = i + 1; j < parsed.length; j++) {
        let a = parsed[i]
        let b = parsed[j]

        if (a.variantSignature !== b.variantSignature) continue

        if (a.raw === b.raw || isEquivalent(designSystem, a.raw, b.raw)) {
          findings.push({
            rule: 'equivalent-duplicate',
            severity: 'info',
            file: group.file,
            line: group.line,
            group: group.classes.join(' '),
            classes: [a.raw, b.raw],
            variant: a.variant,
            property: null,
            message: `\`${a.raw}\` and \`${b.raw}\` are equivalent utilities.`,
          })
          continue
        }

        for (let [property, values] of a.declarations) {
          let otherValues = b.declarations.get(property)
          if (otherValues === undefined) continue
          if (sameValues(values, otherValues)) continue

          findings.push({
            rule: 'property-conflict',
            severity: 'warning',
            file: group.file,
            line: group.line,
            group: group.classes.join(' '),
            classes: [a.raw, b.raw],
            variant: a.variant,
            property,
            message: `\`${a.raw}\` and \`${b.raw}\` set \`${property}\` to different values.`,
          })
        }
      }
    }
  }

  sortFindings(findings)

  return findings
}

function sortFindings(findings: Finding[]) {
  findings.sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.line - b.line ||
      a.rule.localeCompare(b.rule) ||
      a.classes.join(' ').localeCompare(b.classes.join(' ')) ||
      (a.property ?? '').localeCompare(b.property ?? '') ||
      a.message.localeCompare(b.message),
  )
}

function parseClass(designSystem: DesignSystem, raw: string): ParsedClass | null {
  for (let candidate of designSystem.parseCandidate(raw)) {
    let ast = designSystem.compileAstNodes(candidate)
    if (ast.length === 0) continue

    let declarations = collectDeclarations(ast.map((entry) => entry.node))
    if (declarations.size === 0) continue

    return {
      raw,
      variant: variantLabel(designSystem, candidate),
      variantSignature: variantSignature(designSystem, candidate),
      declarations,
    }
  }

  return null
}

function isEquivalent(designSystem: DesignSystem, a: string, b: string): boolean {
  if (a === b) return true
  if (!needsCanonicalization(a) && !needsCanonicalization(b)) return false
  return canonicalizeCandidate(designSystem, a) === canonicalizeCandidate(designSystem, b)
}

function variantLabel(designSystem: DesignSystem, candidate: Candidate): string {
  let variants = candidate.variants.map((variant) => designSystem.printVariant(variant))
  return `${variants.length > 0 ? `${variants.join(':')}:` : ''}${candidate.important ? '!' : ''}`
}

function variantSignature(designSystem: DesignSystem, candidate: Candidate): string {
  return JSON.stringify({
    variants: candidate.variants.map((variant) => designSystem.printVariant(variant)),
    important: candidate.important,
  })
}

function collectDeclarations(nodes: AstNode[]): Map<string, string[]> {
  let declarations = new Map<string, string[]>()

  function visit(node: AstNode) {
    if (node.kind === 'declaration') {
      if (node.value === undefined) return

      let values = declarations.get(node.property)
      if (values === undefined) declarations.set(node.property, (values = []))
      values.push(node.value)
      return
    }

    if ('nodes' in node) {
      for (let child of node.nodes) visit(child)
    }
  }

  for (let node of nodes) visit(node)

  return declarations
}

function sameValues(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  let left = [...a].sort()
  let right = [...b].sort()
  return left.every((value, index) => value === right[index])
}
