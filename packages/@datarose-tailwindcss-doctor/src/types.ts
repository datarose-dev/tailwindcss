import type { __unstable__loadDesignSystem } from 'tailwindcss'

export type DesignSystem = Awaited<ReturnType<typeof __unstable__loadDesignSystem>>

export type Severity = 'error' | 'warn' | 'info'

export type Rule = 'property-conflict' | 'equivalent-duplicate'

export interface Finding {
  rule: Rule
  severity: Severity
  file: string
  line: number
  group: string
  classes: [string, string]
  variant: string
  property: string | null
  message: string
}

export interface Report {
  schemaVersion: 1
  findings: Finding[]
  summary: {
    error: number
    warn: number
    info: number
    total: number
  }
}
