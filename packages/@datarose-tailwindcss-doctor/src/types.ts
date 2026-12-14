import type { __unstable__loadDesignSystem } from 'tailwindcss'

export type DesignSystem = Awaited<ReturnType<typeof __unstable__loadDesignSystem>>

export type Severity = 'error' | 'warning' | 'info'

export type Rule =
  | 'property-conflict'
  | 'equivalent-duplicate'
  | 'invalid-apply'
  | 'invalid-variant'
  | 'invalid-tailwind-directive'
  | 'deprecated-at-rule'
  | 'invalid-screen'
  | 'used-blocklisted-class'
  | 'recommended-variant-order'
  | 'suggest-canonical-classes'
  | 'unused-theme-token'
  | 'undefined-css-variable'
  | 'duplicate-theme-token'
  | 'missing-source-path'
  | 'empty-source-glob'
  | 'missing-reference'
  | 'circular-import'

export interface Finding {
  rule: Rule
  severity: Severity
  file: string
  line: number
  group: string
  classes: string[]
  variant: string
  property: string | null
  message: string
  suggestion?: string
}

export interface Report {
  schemaVersion: 1
  findings: Finding[]
  summary: {
    error: number
    warning: number
    info: number
    total: number
  }
}
