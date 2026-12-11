import { exec, execSync } from 'node:child_process'
import fs from 'node:fs/promises'
import path, { dirname } from 'node:path'
import url from 'node:url'

const __dirname = path.dirname(url.fileURLToPath(import.meta.url))
let root = path.resolve(__dirname, '..')

let paths = JSON.parse(execSync('pnpm --silent -r list --depth -1 --json').toString())
  .map(({ path }) => path)
  .filter((x) => {
    let relative = path.relative(root, x)
    return relative !== '' && !relative.startsWith(`playgrounds${path.sep}`)
  })
  .map((x) => path.join(x, 'package.json'))

let workspaces = new Map()

// Track all the workspaces
for (let path of paths) {
  let pkg = await fs.readFile(path, 'utf8').then(JSON.parse)
  if (pkg.private) continue
  if (process.env.GITHUB_SHA) {
    pkg.gitHead = process.env.GITHUB_SHA
    await fs.writeFile(path, `${JSON.stringify(pkg, null, 2)}\n`)
  }
  workspaces.set(pkg.name, {
    version: pkg.version ?? '',
    dir: dirname(path),
    hasBundledDependencies: pkg.bundledDependencies?.length > 0 ?? false,
  })
}

// Clean dist folder
await fs.rm(path.join(root, 'dist'), { recursive: true, force: true })

Promise.all(
  [...workspaces.entries()].map(async ([name, { dir, hasBundledDependencies }]) => {
    function pack() {
      return new Promise((resolve) => {
        // `bundledDependencies` can only be packed with the hoisted node linker
        // since pnpm v10. We opt into it for those packages only, instead of
        // changing the node linker for the entire workspace.
        exec(
          `pnpm pack --pack-gzip-level=0 --pack-destination="${path.join(root, 'dist').replace(/\\/g, '\\\\')}"${hasBundledDependencies ? ' --config.node-linker=hoisted' : ''}`,
          { cwd: dir },
          (err, stdout, stderr) => {
            if (err) {
              console.error(err, stdout, stderr)
            }

            resolve(lastLine(stdout.trim()))
          },
        )
      })
    }

    let filename = await pack()
    // Remove version suffix
    await fs.rename(
      path.join(root, 'dist', path.basename(filename)),
      path.join(root, 'dist', pkgToFilename(name)),
    )
  }),
).then(() => {
  console.log('Done.')
})

function pkgToFilename(name) {
  return `${name.replace('@', '').replace('/', '-')}.tgz`
}

function lastLine(str) {
  let index = str.lastIndexOf('\n')
  if (index === -1) return str
  return str.slice(index + 1)
}
