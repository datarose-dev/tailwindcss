// Rewrites this checkout into a datarose-scoped release tree.
//
// Kept as a release-time transform instead of renaming the source tree so
// upstream merges stay conflict-free. Run on a clean checkout; the workflow
// does this on a disposable runner.
import { execFileSync } from 'node:child_process'
import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

let dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], {
  encoding: 'utf8',
})
if (dirty.trim()) {
  throw new Error('Refusing to rewrite a dirty checkout. Commit or stash tracked changes first.')
}

/** @returns {string[]} */
function workspacePackages() {
  let names = []
  let roots = ['packages', 'crates/node', 'crates/node/npm']

  // The npm wrapper for the Rust crate lives at crates/node/package.json.
  try {
    let pkg = JSON.parse(readFileSync('crates/node/package.json', 'utf8'))
    if (typeof pkg.name === 'string') names.push(pkg.name)
  } catch {}

  for (let root of roots) {
    let entries
    try {
      entries = readdirSync(root, { withFileTypes: true })
    } catch {
      continue
    }

    for (let entry of entries) {
      if (!entry.isDirectory()) continue
      let manifest = join(root, entry.name, 'package.json')
      try {
        let pkg = JSON.parse(readFileSync(manifest, 'utf8'))
        if (typeof pkg.name === 'string') names.push(pkg.name)
      } catch {}
    }
  }

  return names
}

// Longest first so `@tailwindcss/oxide-linux-x64-gnu` wins over `@tailwindcss/oxide`.
let map = new Map(
  workspacePackages()
    .sort((a, b) => b.length - a.length)
    .map((name) => [
      name,
      name === 'tailwindcss'
        ? '@datarose/tailwindcss'
        : `@datarose/tailwindcss-${name.slice('@tailwindcss/'.length)}`,
    ]),
)

let replacements = []
for (let [from, to] of map) {
  let escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  replacements.push([
    new RegExp(`(['"\`])${escaped}(?=\\/|\\1)`, 'g'),
    (_, quote) => `${quote}${to}`,
  ])
  replacements.push([new RegExp(`(?<![\\w@/-])${escaped}(?=#)`, 'g'), to])
}

// Handle unquoted YAML package keys and CLI filters without rewriting identifiers in source.
for (let [from, to] of map) {
  let escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  replacements.push([
    new RegExp(`^(\\s*)${escaped}(:\\s)`, 'gm'),
    (_, indent, colon) => `${indent}"${to}"${colon}`,
  ])
}
replacements.push([/--filter=tailwindcss(?![\w-])/g, '--filter=@datarose/tailwindcss'])
replacements.push([
  /--filter=(@tailwindcss\/[a-z0-9-]+)/g,
  (_, name) => `--filter=${map.get(name) ?? name}`,
])

// Keep every workspace manifest's npm provenance aligned with this publishing repository.
replacements.push([
  /"repository"\s*:\s*\{[^{}]*\}/g,
  (repository) =>
    repository.replace(
      /("url"\s*:\s*")(?:git\+)?https:\/\/github\.com\/tailwindlabs\/tailwindcss\.git(")/,
      '$1https://github.com/datarose-dev/tailwindcss.git$2',
    ),
])

let changed = 0

for (let file of execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0')) {
  if (!file) continue
  if (file.startsWith('playgrounds/')) continue
  if (file === 'scripts/release/rename-for-datarose.mjs') continue

  let stat = lstatSync(file)
  if (!stat.isFile()) continue

  let source = readFileSync(file)
  if (source.includes(0)) continue

  let before = source.toString('utf8')
  let after = before

  for (let [pattern, replacement] of replacements) {
    after = after.replace(pattern, replacement)
  }

  if (after !== before) {
    writeFileSync(file, after)
    changed++
  }
}

console.log(`Rewrote ${changed} files for the datarose scope.`)

// Playgrounds reference published tailwindcss versions and are not published.
let workspaceFile = 'pnpm-workspace.yaml'
let workspace = readFileSync(workspaceFile, 'utf8')
let withoutPlaygrounds = workspace.replace(/^\s*-\s*'playgrounds\/\*'\s*\n/m, '')
if (withoutPlaygrounds !== workspace) {
  writeFileSync(workspaceFile, withoutPlaygrounds)
  console.log('Removed playgrounds from the release workspace.')
}
