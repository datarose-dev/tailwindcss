import type { AstNode } from './ast'
import { parse, toCss, type SelectorAstNode } from './selector-parser'
import { escape, unescape } from './utils/escape'
import { segment } from './utils/segment'
import { walk, WalkAction } from './walk'

export type ObfuscateMapper = (className: string) => string

export type ObfuscateConfig = {
  include?: string[]
  exclude?: string[]
}

export type ObfuscateOptions = ObfuscateConfig & {
  enabled?: boolean
  map?: ObfuscateMapper
}

export type ObfuscateState = {
  include: string[]
  exclude: string[]
  map: ObfuscateMapper
  mapping: Map<string, string>
  rename(className: string): string
}

function normalizePattern(pattern: string) {
  let value = pattern.trim()

  if (value.length === 0) {
    throw new Error('`@obfuscate` patterns must not be empty.')
  }

  if (value[0] === '.') {
    value = value.slice(1)
  }

  if (value.length === 0) {
    throw new Error('`@obfuscate` patterns must not be empty.')
  }

  return value
}

function patternToRegExp(pattern: string) {
  let source = '^'

  for (let char of pattern) {
    if (char === '*') {
      source += '.*'
    } else if (char === '?') {
      source += '.'
    } else {
      source += char.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
    }
  }

  return new RegExp(source + '$')
}

function unquote(value: string) {
  if (value.length >= 2) {
    let first = value[0]
    let last = value[value.length - 1]

    if ((first === '"' || first === "'") && last === first) {
      return value.slice(1, -1)
    }
  }

  return value
}

export function parseObfuscateDirectives(ast: AstNode[]): {
  enabled: boolean
  include: string[]
  exclude: string[]
} {
  let include: string[] = []
  let exclude: string[] = []
  let enabled = false

  walk(ast, (node) => {
    if (node.kind !== 'at-rule' || node.name !== '@obfuscate') return

    if (node.nodes.length > 0) {
      throw new Error('`@obfuscate` cannot have a body.')
    }

    let params = node.params.trim()
    let negated = false

    if (params === 'not' || params.startsWith('not ')) {
      negated = true
      params = params.slice(3).trim()
    }

    if (params.length === 0) {
      throw new Error('`@obfuscate` requires at least one class pattern.')
    }

    for (let part of segment(params, ',')) {
      let pattern = normalizePattern(unquote(part.trim()))
      if (negated) {
        exclude.push(pattern)
      } else {
        include.push(pattern)
      }
    }

    enabled = true
    return WalkAction.Replace([])
  })

  return { enabled, include, exclude }
}

export function resolveObfuscation(
  option: ObfuscateOptions | undefined,
  directives: { enabled: boolean; include: string[]; exclude: string[] },
  configs: ObfuscateConfig[],
): ObfuscateState | null {
  if (option?.enabled === false) {
    return null
  }

  let enabled = option?.enabled === true || directives.enabled || configs.length > 0

  if (!enabled) {
    return null
  }

  if (typeof option?.map !== 'function') {
    throw new Error(
      'Class obfuscation is enabled but no `map` function was provided. Use the `obfuscate` option of `compile()` or the Vite plugin.',
    )
  }

  let include = [...(option.include ?? []), ...directives.include]
  let exclude = [...(option.exclude ?? []), ...directives.exclude]

  for (let config of configs) {
    include.push(...(config.include ?? []))
    exclude.push(...(config.exclude ?? []))
  }

  if (include.length === 0) {
    include.push('*')
  }

  let includePatterns = include.map(patternToRegExp)
  let excludePatterns = exclude.map(patternToRegExp)

  let mapping = new Map<string, string>()
  let reverse = new Map<string, string>()
  let generated = new Set<string>()

  let map = option.map

  return {
    include,
    exclude,
    map,
    mapping,
    rename(className) {
      let cached = mapping.get(className)
      if (cached !== undefined) {
        return cached
      }

      if (generated.has(className)) {
        return className
      }

      if (excludePatterns.some((pattern) => pattern.test(className))) {
        return className
      }

      if (!includePatterns.some((pattern) => pattern.test(className))) {
        return className
      }

      let obfuscated = map(className)

      if (obfuscated === className) {
        return className
      }

      let existing = reverse.get(obfuscated)
      if (existing !== undefined && existing !== className) {
        throw new Error(
          `Class obfuscation produced the same name for \`${existing}\` and \`${className}\`: \`${obfuscated}\`.`,
        )
      }

      mapping.set(className, obfuscated)
      reverse.set(obfuscated, className)
      generated.add(obfuscated)

      return obfuscated
    },
  }
}

function rewriteSelectorNode(node: SelectorAstNode, state: ObfuscateState): boolean {
  if (node.kind === 'selector') {
    if (node.value[0] !== '.') {
      return false
    }

    let className = unescape(node.value.slice(1))
    let obfuscated = state.rename(className)

    if (obfuscated === className) {
      return false
    }

    node.value = `.${escape(obfuscated)}`
    return true
  }

  if (
    node.kind === 'function' ||
    node.kind === 'complex' ||
    node.kind === 'compound' ||
    node.kind === 'list'
  ) {
    let changed = false

    for (let child of node.nodes) {
      changed = rewriteSelectorNode(child, state) || changed
    }

    return changed
  }

  return false
}

export function obfuscateSelectors(ast: AstNode[], state: ObfuscateState) {
  walk(ast, (node) => {
    if (node.kind !== 'rule') return

    let selector = parse(node.selector)
    let changed = false

    for (let child of selector) {
      changed = rewriteSelectorNode(child, state) || changed
    }

    if (changed) {
      node.selector = toCss(selector)
    }
  })
}

export function rewriteClassTokens(value: string, mapping: Map<string, string>): string {
  if (mapping.size === 0) {
    return value
  }

  return value.replace(/[^\s]+/g, (token) => mapping.get(token) ?? token)
}
