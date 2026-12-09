import { rewriteClassTokens } from 'tailwindcss'

/**
 * Rewrite class names inside static `class`/`className` attributes and object
 * properties (for example `class: "..."` in compiled Vue render functions).
 *
 * Dynamic class expressions are intentionally not rewritten; their runtime
 * value is not known at build time.
 */
export function rewriteClassAttributes(code: string, mapping: Map<string, string>) {
  return code.replace(
    /(\b(?:class|className)\s*[:=]\s*)(["'`])([^"'`]*?)\2/g,
    (match, prefix: string, quote: string, value: string) => {
      let next = rewriteClassTokens(value, mapping)
      return next === value ? match : `${prefix}${quote}${next}${quote}`
    },
  )
}
