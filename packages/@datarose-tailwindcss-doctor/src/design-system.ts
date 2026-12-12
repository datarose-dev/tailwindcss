import fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { __unstable__loadDesignSystem } from 'tailwindcss'

export type DesignSystem = Awaited<ReturnType<typeof __unstable__loadDesignSystem>>

/**
 * Load a design system from the user's CSS entry point. Only relative imports
 * and the `tailwindcss` package are resolved; plugins and other bare packages
 * are intentionally out of scope for this draft.
 */
export async function loadDesignSystem(cssPath: string): Promise<DesignSystem> {
  let css = await fs.readFile(cssPath, 'utf8')

  return __unstable__loadDesignSystem(css, {
    base: path.dirname(cssPath),
    from: cssPath,
    async loadStylesheet(id, base) {
      let resolved = await resolveStylesheet(id, base)
      return {
        path: resolved,
        base: path.dirname(resolved),
        content: await fs.readFile(resolved, 'utf8'),
      }
    },
  })
}

async function resolveStylesheet(id: string, base: string): Promise<string> {
  for (let packageName of ['tailwindcss', '@datarose/tailwindcss']) {
    if (id === packageName) {
      let packageJson = resolveFrom(base, `${packageName}/package.json`, true)
      return path.join(path.dirname(packageJson), 'index.css')
    }

    if (id.startsWith(`${packageName}/`)) {
      return resolveFrom(base, id, true)
    }
  }

  if (id.startsWith('.') || path.isAbsolute(id)) {
    let resolved = path.resolve(base, id)
    if (path.extname(resolved) === '') resolved += '.css'
    await fs.access(resolved)
    return resolved
  }

  let resolved = resolveFrom(base, id, true)
  if (path.extname(resolved) === '.css') return resolved

  throw new Error(
    `Could not resolve '${id}' from '${base}'. tailwind-doctor resolves relative CSS files and the tailwindcss or @datarose/tailwindcss package.`,
  )
}

function resolveFrom(base: string, id: string, optional = false): string {
  try {
    return createRequire(path.join(base, '__tailwind_doctor__.js')).resolve(id)
  } catch (error) {
    if (optional) {
      try {
        return createRequire(import.meta.url).resolve(id)
      } catch {
        // Fall through to the original error below.
      }
    }

    throw new Error(
      `Could not resolve '${id}' from '${base}'. tailwind-doctor resolves relative CSS files and the tailwindcss package.`,
      { cause: error },
    )
  }
}
