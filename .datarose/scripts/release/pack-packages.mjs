// Pack every public workspace into flat .tgz archives under dist/.
import { execFile, execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const root = path.resolve(import.meta.dirname, '../../..')
const dist = path.join(root, 'dist')
const listing = execFileSync('pnpm', ['--silent', '-r', 'list', '--depth', '-1', '--json'], {
  cwd: root,
})

const workspaces = []

// Track all the workspaces
for (const { path: dir } of JSON.parse(listing)) {
  const relative = path.relative(root, dir)
  if (!relative || relative.startsWith(`playgrounds${path.sep}`)) continue
  const manifest = path.join(dir, 'package.json')
  const pkg = JSON.parse(await fs.readFile(manifest, 'utf8'))
  if (pkg.private) continue
  if (process.env.GITHUB_SHA) {
    pkg.gitHead = process.env.GITHUB_SHA
    await fs.writeFile(manifest, `${JSON.stringify(pkg, null, 2)}\n`)
  }
  workspaces.push({ dir, pkg })
}

// Clean dist folder
await fs.rm(dist, { recursive: true, force: true })
await Promise.all(workspaces.map(pack))
console.log('Done.')

async function pack({ dir, pkg }) {
  const args = ['pack', '--pack-gzip-level=0', `--pack-destination=${dist}`]
  // `bundledDependencies` can only be packed with the hoisted node linker
  // since pnpm v10. We opt into it for those packages only, instead of
  // changing the node linker for the entire workspace.
  if (pkg.bundledDependencies?.length) args.push('--config.node-linker=hoisted')
  const { stdout } = await run('pnpm', args, { cwd: dir })
  const filename = path.basename(stdout.trim().split('\n').at(-1))
  if (!filename.endsWith('.tgz')) throw new Error(`Missing pack output for ${pkg.name}`)

  // Remove version suffix
  const archive = `${pkg.name.replace('@', '').replace('/', '-')}.tgz`
  await fs.rename(path.join(dist, filename), path.join(dist, archive))
}
