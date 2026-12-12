// Choose the next version from npm history and the requested bump, then set GITHUB_OUTPUT.
import { appendFileSync } from 'node:fs'

const registryURL = 'https://registry.npmjs.org/@datarose%2Ftailwindcss'
function parseVersion(version) {
  let match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-datarose\.([1-9]\d*))?$/.exec(version)
  if (!match) return null

  let parts = match.slice(1).map((part) => (part === undefined ? null : Number(part)))
  if (parts.some((part) => part !== null && !Number.isSafeInteger(part))) {
    throw new Error(`Version contains an unsupported unsafe integer: ${version}`)
  }
  return { major: parts[0], minor: parts[1], patch: parts[2], sequence: parts[3] }
}

function compare(a, b) {
  for (let key of ['major', 'minor', 'patch']) {
    if (a[key] !== b[key]) return a[key] - b[key]
  }
  if (a.sequence === null && b.sequence !== null) return 1
  if (a.sequence !== null && b.sequence === null) return -1
  return (a.sequence ?? 0) - (b.sequence ?? 0)
}

function format({ major, minor, patch, sequence }) {
  return `${major}.${minor}.${patch}${sequence === null ? '' : `-datarose.${sequence}`}`
}

export async function resolveNextVersion({
  baseBump = 'none',
  releaseType = 'datarose',
  fetchImpl = fetch,
} = {}) {
  if (!['none', 'patch', 'minor', 'major'].includes(baseBump)) {
    throw new Error(`Invalid base bump: ${baseBump}`)
  }
  if (!['datarose', 'stable'].includes(releaseType)) {
    throw new Error(`Invalid release type: ${releaseType}`)
  }

  let response = await fetchImpl(registryURL, {
    headers: { Accept: 'application/vnd.npm.install-v1+json' },
  })
  if (!response.ok) throw new Error(`npm registry returned HTTP ${response.status}`)
  let metadata = await response.json()
  if (
    !metadata ||
    typeof metadata.versions !== 'object' ||
    metadata.versions === null ||
    Array.isArray(metadata.versions)
  ) {
    throw new Error('npm registry response has no versions object')
  }

  let versions = []
  for (let version of Object.keys(metadata.versions)) {
    let parsed = parseVersion(version)
    if (parsed) versions.push({ version, parsed })
  }
  if (!versions.length) throw new Error('npm registry has no recognized Datarose versions')

  let latest = versions.reduce(
    (max, entry) => (compare(entry.parsed, max) > 0 ? entry.parsed : max),
    versions[0].parsed,
  )
  let next
  if (baseBump === 'none') {
    if (releaseType === 'stable') {
      if (latest.sequence === null) {
        throw new Error('Latest published version is already stable; choose patch, minor, or major')
      }
      next = { ...latest, sequence: null }
    } else if (latest.sequence !== null) {
      next = { ...latest, sequence: latest.sequence + 1 }
    } else {
      next = { ...latest, patch: latest.patch + 1, sequence: 1 }
    }
  } else {
    next = {
      major: latest.major + (baseBump === 'major' ? 1 : 0),
      minor: baseBump === 'major' ? 0 : latest.minor + (baseBump === 'minor' ? 1 : 0),
      patch: ['major', 'minor'].includes(baseBump) ? 0 : latest.patch + 1,
      sequence: releaseType === 'datarose' ? 1 : null,
    }
  }

  if (Object.values(next).some((part) => part !== null && !Number.isSafeInteger(part))) {
    throw new Error('Next version would exceed supported safe integer range')
  }
  let version = format(next)
  if (versions.some((entry) => compare(next, entry.parsed) === 0)) {
    throw new Error(`Version ${version} is already published`)
  }
  if (compare(next, latest) <= 0) {
    throw new Error(`Next version ${version} is not newer than published versions`)
  }
  return { version, npmTag: releaseType === 'datarose' ? 'next' : 'latest' }
}

async function main() {
  let { version, npmTag } = await resolveNextVersion({
    baseBump: process.env.BASE_BUMP || 'none',
    releaseType: process.env.RELEASE_TYPE || 'datarose',
  })
  let output = process.env.GITHUB_OUTPUT
  if (!output) throw new Error('GITHUB_OUTPUT is required')
  appendFileSync(output, `version=${version}\nnpm_tag=${npmTag}\n`)
  let summary = `Selected release version: ${version} (npm tag: ${npmTag})`
  console.log(summary)
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`)
}

if (process.argv[1] && decodeURIComponent(new URL(import.meta.url).pathname) === process.argv[1]) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
