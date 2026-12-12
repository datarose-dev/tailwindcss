// Given a version, figure out what the release notes are so that we can use this to pre-fill the
// release notes on a GitHub release for the current version.

import { readFile } from 'node:fs/promises'

let version = process.argv[2] || process.env.npm_package_version
if (!version) {
  const manifest = new URL('../../../packages/tailwindcss/package.json', import.meta.url)
  version = JSON.parse(await readFile(manifest, 'utf8')).version
}

const changelog = await readFile(new URL('../../../CHANGELOG.md', import.meta.url), 'utf8')
const lines = changelog.split(/\r?\n/)
const heading = lines.findIndex((line) => line.startsWith(`## [${version}] - `))
let notes = ''
if (heading !== -1) {
  for (const line of lines.slice(heading + 1)) {
    if (line.startsWith('## ') || /^\[.+\]: /.test(line)) break
    notes += `${line}\n`
  }
}
console.log(notes.trim() || `Placeholder release notes for version: v${version}`)
