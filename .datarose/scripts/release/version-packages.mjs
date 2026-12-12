// Set every public workspace version explicitly.
// Usage: node .datarose/scripts/release/version-packages.mjs <version>
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import prettier from 'prettier'

const root = path.resolve(import.meta.dirname, '../../..')
const version = process.argv[2] || null

// The known workspace is: @tailwindcss/oxide
// All the workspaces in `crates/node/npm/*` should always be in sync with
// `@tailwindcss/oxide`. You can think of them as one big package, but they are
// split into multiple packages because they are OS specific.
const syncedWorkspaces = new Map([
  [
    '@tailwindcss/oxide',
    [
      'crates/node/npm/android-arm-eabi',
      'crates/node/npm/android-arm64',
      'crates/node/npm/darwin-arm64',
      'crates/node/npm/darwin-x64',
      'crates/node/npm/freebsd-x64',
      'crates/node/npm/linux-arm-gnueabihf',
      'crates/node/npm/linux-arm64-gnu',
      'crates/node/npm/linux-arm64-musl',
      'crates/node/npm/linux-x64-gnu',
      'crates/node/npm/linux-x64-musl',
      'crates/node/npm/wasm32-wasi',
      'crates/node/npm/win32-arm64-msvc',
      'crates/node/npm/win32-x64-msvc',
    ],
  ],
  ['@tailwindcss/cli', ['packages/@tailwindcss-standalone']],
])

const inverseSyncedWorkspaces = new Map()

for (let [name, paths] of syncedWorkspaces) {
  for (let [idx, filePath] of paths.entries()) {
    // Make sure all the paths are absolute paths
    paths[idx] = path.resolve(root, filePath, 'package.json')

    // Make sure inverse lookup table exists
    inverseSyncedWorkspaces.set(paths[idx], name)
  }
}

async function updateVersion(pkgPath, version) {
  let pkg = JSON.parse(await fs.readFile(pkgPath, 'utf8'))
  if (version !== '') {
    // Ensure the version is set after the name and before everything else
    delete pkg.version
    // This allows us to keep the order of the keys in the package.json
    pkg = { name: pkg.name, version, ...pkg }
  }
  const formatted = await prettier.format(JSON.stringify(pkg), { filepath: pkgPath })
  await fs.writeFile(pkgPath, formatted)
}

async function main() {
  const stdout = execFileSync('pnpm', ['--silent', '-r', 'list', '--depth', '-1', '--json'], {
    cwd: root,
  })
  const paths = JSON.parse(stdout)
    .map(({ path }) => path)
    .filter((x) => {
      let relative = path.relative(root, x)
      return (
        relative !== '' &&
        !relative.startsWith(`playgrounds${path.sep}`) &&
        relative !== 'integrations' &&
        relative !== path.join('packages', 'internal-example-plugin')
      )
    })

  if (version !== null) {
    for (let pkgPath of paths.map((x) => path.join(x, 'package.json'))) {
      await updateVersion(pkgPath, version)
    }

    console.log('Done.')
    return
  }

  let packagePaths = paths
    .map((x) => path.join(x, 'package.json'))
    // Workspaces that are in sync with another workspace should not be updated
    // manually, they should be updated by updating the main workspace.
    .filter((x) => !inverseSyncedWorkspaces.has(x))

  let workspaces = new Map()

  // Track all the workspaces
  for (let path of packagePaths) {
    let pkg = await fs.readFile(path, 'utf8').then(JSON.parse)
    if (pkg.private) continue
    workspaces.set(pkg.name, { version: pkg.version ?? '', path })
  }

  // Build the editable output
  let lines = ['# Update the versions of the packages you want to change', '']
  for (let [name, info] of workspaces) {
    lines.push(`${name}: ${info.version}`)
  }
  let output = lines.join('\n')

  // Edit the file
  {
    // Figure out which editor to use.
    //
    // In this case we still split on whitespace, because it can happen that the
    // EDITOR env variable is configured as `code --wait`. This means that we
    // want `code` as the editor, but `--wait` is one of the arguments.
    if (!process.env.EDITOR?.trim()) throw new Error('Set EDITOR or provide a version')
    const [editor, ...args] = process.env.EDITOR.trim().split(/\s+/)

    // Create a temporary file which will be edited
    let filepath = path.resolve(tmpdir(), `version-${randomUUID()}.txt`)
    await fs.writeFile(filepath, output)

    // Edit the file, once the editor is closed, the file will be saved and we
    // can read the changes
    let newOutput
    try {
      execFileSync(editor, [...args, filepath], { stdio: 'inherit' })
      newOutput = (await fs.readFile(filepath, 'utf8')).trim().split('\n')
    } finally {
      // Cleanup temporary file
      await fs.unlink(filepath)
    }

    // Update the package.json files
    for (let line of newOutput) {
      if (line[0] === '#') continue // Skip comment lines
      if (line.trim() === '') continue // Skip empty lines

      let [name, version = ''] = line.split(':').map((x) => x.trim())

      // Figure out all the paths to the package.json files that need to be
      // updated with the new version
      let paths = [
        // The package.json file of the main workspace
        workspaces.get(name).path,

        // The package.json files of the workspaces that are in sync with the
        // main workspace
        ...(syncedWorkspaces.get(name) ?? []),
      ]

      for (let pkgPath of paths) {
        await updateVersion(pkgPath, version)
      }
    }
  }

  console.log('Done.')
}

await main()
