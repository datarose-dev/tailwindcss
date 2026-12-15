import { analyzeLint, canonicalizeCandidate, needsCanonicalization } from './lint'
import { scanSourceDetails, type ClassGroup } from './scanner'
import type { DesignSystem, Finding } from './types'

export interface Source {
  file: string
  source: string
}

/**
 * Analyze already-read sources with an existing design system.
 *
 * Integrations own discovery and reading. This function only scans class
 * groups, class tokens and CSS directives, so CSS is never parsed and files
 * are never globbed here.
 */
export function analyzeSources(designSystem: DesignSystem, sources: Source[]): Finding[] {
  let groups: ClassGroup[] = []
  let findings: Finding[] = []
  for (let source of sources) {
    let scan = scanSourceDetails(source.source, designSystem, source.file)
    groups.push(...scan.groups)
    findings.push(...analyzeLint(designSystem, source.file, source.source, scan.tokens))
  }
  findings.push(...analyzeGroups(designSystem, groups))
  sortFindings(findings)
  return findings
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
