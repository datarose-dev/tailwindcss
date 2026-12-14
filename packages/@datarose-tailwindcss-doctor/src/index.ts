import { analyzeGroups } from './engine'
import { scanSource } from './scanner'
import type { DesignSystem, Finding } from './types'

export { analyzeGroups } from './engine'
export { formatJson, formatText } from './report'
export { scanSource, type ClassGroup } from './scanner'
export type { DesignSystem, Finding, Report, Rule, Severity } from './types'

export interface Source {
  file: string
  source: string
}

/**
 * Analyze already-read sources with an existing design system.
 *
 * Integrations own discovery and reading. This function only scans class
 * groups and compares them, so CSS is never parsed and files are never globbed
 * here.
 */
export function analyzeSources(designSystem: DesignSystem, sources: Source[]): Finding[] {
  let groups = []

  for (let source of sources) {
    groups.push(...scanSource(source.source, designSystem, source.file))
  }

  return analyzeGroups(designSystem, groups)
}
