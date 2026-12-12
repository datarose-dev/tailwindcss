import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../scripts/release/publish-packages.mjs', import.meta.url))
const root = path.resolve(path.dirname(script), '../../..')
let activeStatePath
const server = http.createServer((request, response) => {
  const state = JSON.parse(readFileSync(activeStatePath, 'utf8'))
  if (state.mode === 'http-error') {
    response.writeHead(503).end('unavailable')
    return
  }
  if (state.mode === 'malformed') {
    response.writeHead(200).end('{')
    return
  }
  const [, encodedName, encodedVersion] = new URL(request.url, 'http://localhost').pathname.split(
    '/',
  )
  const name = decodeURIComponent(encodedName)
  const version = decodeURIComponent(encodedVersion)
  const pkg = state.versions[`${name}/${version}`]
  if (!pkg) response.writeHead(404).end()
  else response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(pkg))
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const registry = `http://127.0.0.1:${server.address().port}`

async function run(packages, options = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'publish-packages-'))
  const dist = path.join(dir, 'dist')
  const bin = path.join(dir, 'bin')
  mkdirSync(dist)
  mkdirSync(bin)
  for (const [file, pkg] of Object.entries(packages)) {
    const packageDir = path.join(dir, 'package')
    mkdirSync(packageDir)
    writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify(pkg))
    execFileSync('tar', ['-czf', path.join(dist, file), '-C', dir, 'package'])
    rmSync(packageDir, { recursive: true })
  }
  writeFileSync(
    path.join(bin, 'npm'),
    `#!/usr/bin/env node
const fs = require('fs')
const cp = require('child_process')
const args = process.argv.slice(2)
const archive = args[1]
const state = JSON.parse(fs.readFileSync(process.env.TEST_STATE))
if (!archive.startsWith('./')) process.exit(21)
const pkg = JSON.parse(cp.execFileSync('tar', ['-xOzf', archive, 'package/package.json']))
state.publishPaths.push(archive)
state.attempts++
if (state.failures > 0) {
  state.failures--
  if (state.mode === 'accepted') state.versions[pkg.name + '/' + pkg.version] = pkg
  fs.writeFileSync(process.env.TEST_STATE, JSON.stringify(state))
  console.error(state.mode === 'auth' ? 'E403 forbidden' : 'temporary failure')
  process.exit(1)
}
state.versions[pkg.name + '/' + pkg.version] = pkg
fs.writeFileSync(process.env.TEST_STATE, JSON.stringify(state))
`,
  )
  chmodSync(path.join(bin, 'npm'), 0o755)
  const initial = {
    versions: options.existing ?? {},
    failures: options.failures ?? 0,
    mode: options.mode ?? 'normal',
    publishPaths: [],
    attempts: 0,
  }
  const statePath = path.join(dir, 'state.json')
  writeFileSync(statePath, JSON.stringify(initial))
  activeStatePath = statePath
  const child = spawn('node', [script], {
    cwd: root,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      TEST_STATE: statePath,
      RELEASE_DIST: dist,
      RELEASE_VERSION: '4.3.6-datarose.2',
      GITHUB_SHA: 'abc123',
      NPM_TAG: 'next',
      NPM_CONFIG_REGISTRY: registry,
    },
  })
  let stdout = ''
  let stderr = ''
  child.stdout.setEncoding('utf8').on('data', (chunk) => (stdout += chunk))
  child.stderr.setEncoding('utf8').on('data', (chunk) => (stderr += chunk))
  const result = await new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('close', (status) => resolve({ status, stdout, stderr }))
  })
  const finalState = JSON.parse(readFileSync(statePath, 'utf8'))
  finalState.dist = dist
  rmSync(dir, { recursive: true, force: true })
  return { ...result, state: finalState }
}

const core = { name: '@datarose/tailwindcss', version: '4.3.6-datarose.2', gitHead: 'abc123' }
const plugin = { name: '@datarose/plugin', version: core.version, gitHead: core.gitHead }
const archives = { 'datarose-tailwindcss.tgz': core, 'datarose-plugin.tgz': plugin }
const key = (pkg) => `${pkg.name}/${pkg.version}`

try {
  let result = await run(archives, { existing: { [key(plugin)]: plugin } })
  assert.equal(result.status, 0)
  assert.deepEqual(result.state.publishPaths, [
    `./${path.relative(root, path.join(result.state.dist, 'datarose-tailwindcss.tgz'))}`,
  ])

  result = await run(archives, { failures: 1 })
  assert.equal(result.status, 0)
  assert.equal(result.state.attempts, 3)
  assert.equal(
    result.state.publishPaths.at(-1),
    `./${path.relative(root, path.join(result.state.dist, 'datarose-tailwindcss.tgz'))}`,
  )

  result = await run(archives, { failures: 1, mode: 'accepted' })
  assert.equal(result.status, 0)
  assert.equal(result.state.attempts, 2)

  result = await run({ ...archives, 'invalid.tgz': { ...plugin, gitHead: undefined } })
  assert.notEqual(result.status, 0)
  assert.equal(result.state.attempts, 0)

  result = await run(archives, { existing: { [key(plugin)]: { ...plugin, gitHead: 'other' } } })
  assert.notEqual(result.status, 0)
  assert.equal(result.state.attempts, 0)

  for (const mode of ['http-error', 'malformed']) {
    result = await run(archives, { mode })
    assert.notEqual(result.status, 0)
    assert.equal(result.state.attempts, 0)
  }

  result = await run(archives, { failures: 4 })
  assert.notEqual(result.status, 0)
  assert.equal(result.state.attempts, 3)

  result = await run(archives, { failures: 1, mode: 'auth' })
  assert.notEqual(result.status, 0)
  assert.equal(result.state.attempts, 1)
  console.log('Resumable package publication checks passed')
} finally {
  server.closeAllConnections()
  server.close()
}
