const SEED_ENV = 'TAILWINDCSS_OBFUSCATE_SEED'

type Mapping = {
  forward: Map<string, string>
  reverse: Map<string, string>
}

let mappings = new Map<string, Mapping>()

export function getObfuscateSeed(): string | null {
  if (typeof process === 'undefined' || process.env === undefined) return null
  return process.env[SEED_ENV] || null
}

function fnv1a(input: string, offset: number) {
  let hash = offset >>> 0
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

function digest(seed: string, candidate: string, attempt: number) {
  let input = `${seed}\0${candidate}\0${attempt}`
  let high = fnv1a(input, 0x811c9dc5)
  let low = fnv1a(input, 0x9e3779b9)
  return (BigInt(high) << 32n) | BigInt(low)
}

function toBase36(value: bigint, length: number) {
  return value.toString(36).padStart(length, '0').slice(0, length)
}

function getMapping(seed: string) {
  let mapping = mappings.get(seed)
  if (mapping === undefined) {
    mapping = { forward: new Map(), reverse: new Map() }
    mappings.set(seed, mapping)
  }
  return mapping
}

export function obfuscateClassName(candidate: string, seed = getObfuscateSeed()): string {
  if (seed === null) return candidate

  let mapping = getMapping(seed)
  let existing = mapping.forward.get(candidate)
  if (existing !== undefined) return existing

  for (let attempt = 0; attempt < 100; attempt++) {
    let name = `x${toBase36(digest(seed, candidate, attempt), 8)}`
    if (mapping.reverse.has(name)) continue
    mapping.forward.set(candidate, name)
    mapping.reverse.set(name, candidate)
    return name
  }

  throw new Error(`Could not generate a unique obfuscated name for "${candidate}".`)
}

export function getObfuscateMapping(seed = getObfuscateSeed()): Map<string, string> {
  if (seed === null) return new Map()
  return new Map(mappings.get(seed)?.forward ?? [])
}

export function rewriteClassAttributes(code: string, mapping: Map<string, string>): string {
  if (mapping.size === 0) return code

  return code.replace(
    /(\bclass(?:Name)?\s*=\s*)(["'`])([^"'`]*?)\2/g,
    (match, prefix: string, quote: string, value: string) => {
      let next = value
        .split(/(\s+)/)
        .map((token) => mapping.get(token) ?? token)
        .join('')
      return next === value ? match : `${prefix}${quote}${next}${quote}`
    },
  )
}
