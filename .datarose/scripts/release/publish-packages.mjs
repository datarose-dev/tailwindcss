// Publish the packed archives to npm and resume safely after a partial run.
import { execFileSync, spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const version = process.env.RELEASE_VERSION
const gitHead = process.env.GITHUB_SHA
const tag = process.env.NPM_TAG
const registry = process.env.NPM_CONFIG_REGISTRY || 'https://registry.npmjs.org'
const dist = path.resolve(root, process.env.RELEASE_DIST || 'dist')

if (!version || !gitHead || !tag) {
  throw new Error('RELEASE_VERSION, GITHUB_SHA, and NPM_TAG are required')
}

function packageInfo(archive) {
  return JSON.parse(execFileSync('tar', ['-xOzf', archive, 'package/package.json'], { cwd: root }))
}

async function published(name, expectedVersion) {
  const response = await fetch(
    `${registry}/${encodeURIComponent(name)}/${encodeURIComponent(expectedVersion)}`,
    { headers: { Accept: 'application/vnd.npm.install-v1+json' } },
  )
  if (response.status === 404) return { exists: false }
  if (!response.ok)
    throw new Error(`npm registry returned HTTP ${response.status} for ${name}@${expectedVersion}`)
  let metadata
  try {
    metadata = await response.json()
  } catch {
    throw new Error(`npm registry returned malformed metadata for ${name}@${expectedVersion}`)
  }
  if (metadata.name !== name || metadata.version !== expectedVersion) {
    throw new Error(`npm registry returned mismatched metadata for ${name}@${expectedVersion}`)
  }
  return { exists: true, gitHead: metadata.gitHead }
}

const archives = readdirSync(dist)
  .filter((name) => name.endsWith('.tgz'))
  .map((name) => `./${path.relative(root, path.join(dist, name))}`)
const packages = archives.map((archive) => ({ ...packageInfo(archive), archive }))
const names = new Set()
for (const pkg of packages) {
  if (
    typeof pkg.name !== 'string' ||
    !pkg.name.startsWith('@datarose/') ||
    pkg.version !== version ||
    pkg.gitHead !== gitHead ||
    names.has(pkg.name)
  ) {
    throw new Error(`Invalid or duplicate release package in ${pkg.archive}`)
  }
  names.add(pkg.name)
}
const core = packages.find((pkg) => pkg.name === '@datarose/tailwindcss')
if (!core) throw new Error('Missing core @datarose/tailwindcss archive')

// Publish core last: version selection reads its registry history.
const dependencies = packages.filter((pkg) => pkg !== core)
for (const pkg of [...dependencies, core]) {
  const existing = await published(pkg.name, version)
  if (existing.exists && existing.gitHead !== gitHead) {
    throw new Error(
      `${pkg.name}@${version} exists with different or missing gitHead; refusing to skip`,
    )
  }
  if (existing.exists) {
    console.log(`Already published from this commit: ${pkg.name}@${version}`)
    continue
  }

  for (let attempt = 1; attempt <= 3; attempt++) {
    const result = spawnSync('npm', ['publish', pkg.archive, '--tag', tag, '--access', 'public'], {
      cwd: root,
      encoding: 'utf8',
    })
    if (result.stdout) process.stdout.write(result.stdout)
    if (result.stderr) process.stderr.write(result.stderr)
    if (result.status === 0) break

    const afterFailure = await published(pkg.name, version)
    if (afterFailure.exists && afterFailure.gitHead === gitHead) break
    if (afterFailure.exists) {
      throw new Error(`${pkg.name}@${version} appeared with different or missing gitHead`)
    }
    if (/E(401|403)|ENEEDAUTH|EOTP|\b40[13]\b/.test(result.stderr ?? '')) {
      throw new Error(`Permanent npm authorization failure publishing ${pkg.name}@${version}`)
    }
    if (attempt === 3) throw new Error(`Failed to publish ${pkg.name}@${version} after 3 attempts`)
    console.error(`Publish attempt ${attempt} failed; retrying ${pkg.name}@${version}`)
  }
}
