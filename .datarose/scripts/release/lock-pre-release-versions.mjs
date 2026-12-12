import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import prettier from 'prettier'

const root = path.resolve(import.meta.dirname, '../../..')
const listing = execFileSync('pnpm', ['--silent', '-r', 'list', '--depth', '-1', '--json'], {
  cwd: root,
})
for (const { path: dir } of JSON.parse(listing)) {
  const relative = path.relative(root, dir)
  if (!relative || relative.startsWith(`playgrounds${path.sep}`)) continue
  const manifest = path.join(dir, 'package.json')
  const pkg = JSON.parse(await fs.readFile(manifest, 'utf8'))

  // In our case, all pre-release like versions have a `-` in the version
  // number.
  //
  // E.g.:
  //
  // - `0.0.0-development.0`
  // - `0.0.0-insiders.{hash}`
  if (!pkg.version?.includes('-')) continue

  let shouldUpdate = false

  for (let group of [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ]) {
    for (let [name, version] of Object.entries(pkg[group] ?? {})) {
      if (version === 'workspace:*' || !version.startsWith('workspace:')) continue

      // Set the version to `workspace:*`, we don't need to know the exact
      // version because `pnpm` will handle it for us at publishing time.
      pkg[group][name] = 'workspace:*'

      // Whether or not we should update the `package.json` file.
      shouldUpdate = true
    }
  }

  if (shouldUpdate) {
    const formatted = await prettier.format(JSON.stringify(pkg), { filepath: manifest })
    await fs.writeFile(manifest, formatted)
  }
}
console.log('Done.')
