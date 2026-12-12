// Validate the committed release marker and workspace versions without changing them.
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const marker = path.join(root, 'release-version.json')
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-datarose\.([1-9]\d*))?$/

function validVersion(version) {
  const match = versionPattern.exec(version)
  return (
    match &&
    match.slice(1).every((part) => part === undefined || Number.isSafeInteger(Number(part)))
  )
}

export async function readPreparedVersion({ readFileImpl = readFile } = {}) {
  let data
  try {
    data = JSON.parse(await readFileImpl(marker, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT')
      throw new Error('No prepared release marker (release-version.json)')
    throw new Error(`Invalid release-version.json: ${error.message}`)
  }
  if (!data || typeof data.version !== 'string' || !validVersion(data.version)) {
    throw new Error('Invalid prepared version in release-version.json')
  }
  return data.version
}

export function isReleaseWorkspace(workspace) {
  return (
    workspace !== '' &&
    !workspace.startsWith(`playgrounds${path.sep}`) &&
    workspace !== 'integrations' &&
    workspace !== path.join('packages', 'internal-example-plugin')
  )
}

export function getReleaseManifestPaths({ execFileSyncImpl = execFileSync, rootDir = root } = {}) {
  return JSON.parse(
    execFileSyncImpl('pnpm', ['--silent', '-r', 'list', '--depth', '-1', '--json'], {
      cwd: rootDir,
      encoding: 'utf8',
    }),
  )
    .map(({ path: workspace }) => path.relative(rootDir, workspace))
    .filter(isReleaseWorkspace)
    .map((workspace) => path.join(workspace, 'package.json'))
}

export async function validatePreparedRelease({
  version,
  readFileImpl = readFile,
  manifestPaths = getReleaseManifestPaths(),
} = {}) {
  const preparedVersion = version ?? (await readPreparedVersion({ readFileImpl }))
  if (!validVersion(preparedVersion))
    throw new Error(`Invalid prepared version: ${preparedVersion}`)
  for (const manifestPath of manifestPaths) {
    const pkg = JSON.parse(await readFileImpl(path.join(root, manifestPath), 'utf8'))
    if (pkg.version !== preparedVersion) {
      throw new Error(
        `Prepared version mismatch: ${manifestPath} has ${pkg.version}, expected ${preparedVersion}`,
      )
    }
  }
  return {
    version: preparedVersion,
    npmTag: /-datarose\./.test(preparedVersion) ? 'next' : 'latest',
  }
}

async function main() {
  const result = await validatePreparedRelease()
  const output = process.env.GITHUB_OUTPUT
  if (!output) throw new Error('GITHUB_OUTPUT is required')
  const { appendFile } = await import('node:fs/promises')
  await appendFile(output, `version=${result.version}\nnpm_tag=${result.npmTag}\n`)
  console.log(`Prepared release version: ${result.version} (npm tag: ${result.npmTag})`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
