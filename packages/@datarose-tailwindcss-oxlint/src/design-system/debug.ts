const PREFIX = '[@datarose/tailwindcss-oxlint]'

let _enabled: boolean | null = null

/**
 * Check if debug logging is enabled.
 * Activated by `settings.tailwindcss.debug: true` or `DEBUG=@datarose/tailwindcss-oxlint` env var.
 */
export function isDebugEnabled(settings?: Readonly<Record<string, unknown>>): boolean {
  // Env var always wins — avoids needing to change config
  if (process.env.DEBUG === '@datarose/tailwindcss-oxlint') return true

  if (settings !== undefined) {
    const tw = settings?.tailwindcss
    if (tw && typeof tw === 'object' && 'debug' in tw) {
      return (tw as Record<string, unknown>).debug === true
    }
  }

  return false
}

/**
 * Enable debug mode (called once when settings become available).
 */
export function setDebugEnabled(enabled: boolean): void {
  _enabled = enabled
}

/**
 * Log a debug message if debug mode is active.
 */
export function debugLog(message: string): void {
  if (_enabled || process.env.DEBUG === '@datarose/tailwindcss-oxlint') {
    console.error(`${PREFIX} ${message}`)
  }
}

/**
 * Reset debug state (for tests).
 */
export function resetDebug(): void {
  _enabled = null
}
