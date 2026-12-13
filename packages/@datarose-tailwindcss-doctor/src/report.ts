import type { Finding, Report } from './types'

export function formatFinding(finding: Finding): string {
  return `${finding.file}:${finding.line} ${finding.severity} ${finding.rule} ${finding.classes.join(
    ' ',
  )}: ${finding.message}`
}

export function formatText(findings: Finding[]): string {
  if (findings.length === 0) return ''

  return findings.map(formatFinding).join('\n') + '\n'
}

export function formatJson(findings: Finding[]): string {
  return `${JSON.stringify(createReport(findings), null, 2)}\n`
}

function createReport(findings: Finding[]): Report {
  let summary = { error: 0, warning: 0, info: 0, total: findings.length }

  for (let finding of findings) {
    summary[finding.severity]++
  }

  return {
    schemaVersion: 1,
    findings,
    summary,
  }
}
