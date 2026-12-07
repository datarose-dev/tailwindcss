import { getObfuscateMapping, rewriteClassAttributes } from 'tailwindcss'
import type { Plugin } from 'vite'

export function obfuscate(): Plugin {
  return {
    // Step 3 (full build): Apply the obfuscated class names to the markup
    name: '@tailwindcss/vite:obfuscate',
    apply: 'build',
    enforce: 'post',
    renderChunk(code: string) {
      let mapping = getObfuscateMapping()
      if (mapping.size === 0) return null

      let next = rewriteClassAttributes(code, mapping)
      if (next === code) return null
      return { code: next, map: null }
    },
    transformIndexHtml: {
      order: 'post',
      handler(html: string) {
        let mapping = getObfuscateMapping()
        if (mapping.size === 0) return html
        return rewriteClassAttributes(html, mapping)
      },
    },
  }
}
