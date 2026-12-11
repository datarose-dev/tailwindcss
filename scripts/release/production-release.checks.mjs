import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import vm from 'node:vm'

const require = createRequire(import.meta.url)

const root = path.resolve(import.meta.dirname, '../..')
const marker = '<!-- datarose:production-release:v1 -->'
const sourceSha = 'a'.repeat(40)

function inlineScript() {
  const lines = readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8').split('\n')
  const blocks = []
  let block = null
  for (const line of lines) {
    if (block === null && line === '          script: |') {
      block = []
      continue
    }
    if (block !== null) {
      if (line === '' || line.startsWith('            ')) block.push(line.slice(12))
      else {
        blocks.push(block.join('\n'))
        block = null
      }
    }
  }
  if (block !== null) blocks.push(block.join('\n'))
  const script = blocks.find((candidate) => candidate.includes(marker))
  assert.ok(script, 'production release inline script missing')
  return script
}

const sha256 = (value) => `sha256:${createHash('sha256').update(value).digest('hex')}`

function notFound() {
  return Object.assign(new Error('Not Found'), { status: 404 })
}

function harness(options = {}) {
  const calls = []
  const archives = options.archives || { 'pkg-a.tgz': 'contents-a', 'pkg-b.tgz': 'contents-b' }
  const listedFor = (names) =>
    names.map((name) => ({
      name,
      size: Buffer.byteLength(archives[name]),
      digest: sha256(archives[name]),
    }))
  let release = options.release || null
  let published = release ? !release.draft : false
  let assets = options.assets
    ? options.assets.map((entry) =>
        entry.digest === undefined ? { ...entry, digest: sha256(archives[entry.name]) } : entry,
      )
    : published
      ? listedFor(Object.keys(archives))
      : []
  const github = {
    rest: {
      repos: {
        getReleaseByTag: async (input) => {
          calls.push(['getReleaseByTag', input.tag])
          if (release === null || release.tag_name !== input.tag) throw notFound()
          return { data: release }
        },
        createRelease: async (input) => {
          calls.push(['createRelease', input])
          release = {
            id: 100,
            html_url: 'https://github.test/release/100',
            ...input,
          }
          published = false
          return { data: release }
        },
        updateRelease: async (input) => {
          calls.push(['updateRelease', input])
          if (options.updateFail) throw new Error('update failed')
          release = { ...release, ...input }
          if (input.draft === false) {
            published = true
            if (options.corruptAfterPublish) {
              assets = assets.map((asset) => ({ ...asset, digest: `sha256:${'0'.repeat(64)}` }))
            }
          }
          return { data: release }
        },
        getRelease: async (input) => {
          calls.push(['getRelease', input.release_id])
          return { data: release }
        },
        listReleaseAssets: async () => ({ data: assets }),
        uploadReleaseAsset: async (input) => {
          calls.push(['uploadReleaseAsset', input.name, input.headers['content-length']])
          if (options.uploadFail) throw new Error('upload failed')
          assets.push({
            name: input.name,
            size: input.data.length,
            digest: sha256(input.data),
          })
          return { data: assets.at(-1) }
        },
      },
      actions: {
        deleteArtifact: async (input) => {
          calls.push(['deleteArtifact', input.artifact_id])
          if (options.deleteFail) throw new Error('delete failed')
        },
      },
      git: {
        getRef: async (input) => {
          calls.push(['getRef', input.ref])
          if (!options.tagExists && !published) throw notFound()
          return {
            data: {
              object: options.tagObject || { type: 'commit', sha: sourceSha },
            },
          }
        },
      },
    },
    paginate: async (method, input) => {
      calls.push(['paginate', input.release_id, input.per_page])
      const response = await method(input)
      return response.data
    },
  }
  const failures = []
  const env = {
    RELEASE_VERSION: options.version ?? '4.3.6-datarose.2',
    ARTIFACT_DOWNLOAD_RESULT: options.downloadResult ?? 'success',
    ARTIFACT_ID: options.artifactId ?? '42',
  }
  return { calls, failures, github, env, archives }
}

async function run(options = {}) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'production-release-'))
  const setup = harness(options)
  const assetsDirectory = path.join(directory, 'release-assets')
  mkdirSync(assetsDirectory)
  for (const [name, contents] of Object.entries(setup.archives)) {
    writeFileSync(path.join(assetsDirectory, name), contents)
  }
  const previous = process.cwd()
  process.chdir(directory)
  try {
    await new vm.Script(`(async () => {\n${inlineScript()}\n})()`).runInNewContext({
      github: setup.github,
      core: {
        setFailed: (message) => setup.failures.push(message),
      },
      context: {
        repo: { owner: 'o', repo: 'r' },
        runId: 7,
        serverUrl: 'https://github.test',
        sha: sourceSha,
      },
      process: { env: setup.env },
      require,
      console,
    })
  } finally {
    process.chdir(previous)
    rmSync(directory, { recursive: true, force: true })
  }
  return setup
}

function calls(setup, name) {
  return setup.calls.filter((call) => call[0] === name)
}

test('creates a draft, verifies archives, publishes, then deletes the artifact', async () => {
  const setup = await run()
  const [created] = calls(setup, 'createRelease')
  assert.equal(created[1].tag_name, 'v4.3.6-datarose.2')
  assert.equal(created[1].target_commitish, sourceSha)
  assert.equal(created[1].draft, true)
  assert.equal(created[1].prerelease, true)
  assert.equal(created[1].make_latest, 'false')
  assert.equal(calls(setup, 'uploadReleaseAsset').length, 2)
  const [published] = calls(setup, 'updateRelease')
  assert.equal(published[1].draft, false)
  assert.equal(published[1].make_latest, 'false')
  assert.equal(calls(setup, 'deleteArtifact')[0][1], 42)
  assert.equal(setup.failures.length, 0)
})

test('marks a stable release as latest', async () => {
  const setup = await run({ version: '4.3.6' })
  const [created] = calls(setup, 'createRelease')
  assert.equal(created[1].tag_name, 'v4.3.6')
  assert.equal(created[1].prerelease, false)
  const [published] = calls(setup, 'updateRelease')
  assert.equal(published[1].make_latest, 'true')
  assert.equal(setup.failures.length, 0)
})

test('resumes a draft by reusing only matching archives', async () => {
  const setup = await run({
    release: {
      id: 5,
      tag_name: 'v4.3.6-datarose.2',
      body: marker,
      draft: true,
      prerelease: true,
      target_commitish: sourceSha,
      html_url: 'https://github.test/release/5',
    },
    tagExists: true,
    assets: [
      {
        name: 'pkg-a.tgz',
        size: Buffer.byteLength('contents-a'),
      },
    ],
  })
  assert.equal(calls(setup, 'createRelease').length, 0)
  assert.deepEqual(
    calls(setup, 'uploadReleaseAsset').map((call) => call[1]),
    ['pkg-b.tgz'],
  )
  assert.equal(calls(setup, 'updateRelease').length, 1)
  assert.equal(calls(setup, 'deleteArtifact').length, 1)
  assert.equal(setup.failures.length, 0)
})

test('accepts an already published release without republishing it', async () => {
  const setup = await run({
    release: {
      id: 5,
      tag_name: 'v4.3.6-datarose.2',
      body: marker,
      draft: false,
      prerelease: true,
      target_commitish: sourceSha,
      html_url: 'https://github.test/release/5',
    },
  })
  assert.equal(calls(setup, 'updateRelease').length, 0)
  assert.equal(calls(setup, 'uploadReleaseAsset').length, 0)
  assert.equal(calls(setup, 'deleteArtifact').length, 1)
  assert.equal(setup.failures.length, 0)
})

test('rejects a release without the production marker', async () => {
  const setup = await run({
    release: {
      id: 5,
      tag_name: 'v4.3.6-datarose.2',
      body: 'unrelated',
      draft: true,
      prerelease: true,
      target_commitish: sourceSha,
    },
  })
  assert.equal(calls(setup, 'createRelease').length, 0)
  assert.equal(calls(setup, 'uploadReleaseAsset').length, 0)
  assert.equal(calls(setup, 'updateRelease').length, 0)
  assert.equal(calls(setup, 'deleteArtifact').length, 0)
  assert.equal(setup.failures.length, 1)
})

test('rejects an existing tag that is not the source commit', async () => {
  const setup = await run({
    tagExists: true,
    tagObject: { type: 'commit', sha: 'b'.repeat(40) },
  })
  assert.equal(calls(setup, 'createRelease').length, 0)
  assert.equal(calls(setup, 'updateRelease').length, 0)
  assert.equal(calls(setup, 'deleteArtifact').length, 0)
  assert.equal(setup.failures.length, 1)
})

test('rejects a draft archive whose content does not match', async () => {
  const setup = await run({
    release: {
      id: 5,
      tag_name: 'v4.3.6-datarose.2',
      body: marker,
      draft: true,
      prerelease: true,
      target_commitish: sourceSha,
    },
    assets: [
      {
        name: 'pkg-a.tgz',
        size: Buffer.byteLength('contents-a'),
        digest: `sha256:${'0'.repeat(64)}`,
      },
    ],
  })
  assert.equal(calls(setup, 'uploadReleaseAsset').length, 0)
  assert.equal(calls(setup, 'updateRelease').length, 0)
  assert.equal(calls(setup, 'deleteArtifact').length, 0)
  assert.equal(setup.failures.length, 1)
})

test('rejects a draft archive without a verifiable digest', async () => {
  const setup = await run({
    release: {
      id: 5,
      tag_name: 'v4.3.6-datarose.2',
      body: marker,
      draft: true,
      prerelease: true,
      target_commitish: sourceSha,
    },
    assets: [
      {
        name: 'pkg-a.tgz',
        size: Buffer.byteLength('contents-a'),
        digest: null,
      },
    ],
  })
  assert.equal(calls(setup, 'uploadReleaseAsset').length, 0)
  assert.equal(calls(setup, 'updateRelease').length, 0)
  assert.equal(calls(setup, 'deleteArtifact').length, 0)
  assert.equal(setup.failures.length, 1)
})

test('rejects a published release with missing archives', async () => {
  const setup = await run({
    release: {
      id: 5,
      tag_name: 'v4.3.6-datarose.2',
      body: marker,
      draft: false,
      prerelease: true,
      target_commitish: sourceSha,
    },
    assets: [],
  })
  assert.equal(calls(setup, 'uploadReleaseAsset').length, 0)
  assert.equal(calls(setup, 'updateRelease').length, 0)
  assert.equal(calls(setup, 'deleteArtifact').length, 0)
  assert.equal(setup.failures.length, 1)
})

test('does not create a release when the artifact download failed', async () => {
  const setup = await run({ downloadResult: 'failure' })
  assert.equal(calls(setup, 'createRelease').length, 0)
  assert.equal(calls(setup, 'deleteArtifact').length, 0)
  assert.equal(setup.failures.length, 1)
})

test('does not create a release without archives', async () => {
  const setup = await run({ archives: {} })
  assert.equal(calls(setup, 'createRelease').length, 0)
  assert.equal(calls(setup, 'deleteArtifact').length, 0)
  assert.equal(setup.failures.length, 1)
})

test('retains the artifact when an upload fails', async () => {
  const setup = await run({ uploadFail: true })
  assert.equal(calls(setup, 'updateRelease').length, 0)
  assert.equal(calls(setup, 'deleteArtifact').length, 0)
  assert.equal(setup.failures.length, 1)
})

test('retains the artifact when publication fails', async () => {
  const setup = await run({ updateFail: true })
  assert.equal(calls(setup, 'deleteArtifact').length, 0)
  assert.equal(setup.failures.length, 1)
})

test('retains the artifact when final archive verification fails', async () => {
  const setup = await run({ corruptAfterPublish: true })
  assert.equal(calls(setup, 'updateRelease').length, 1)
  assert.equal(calls(setup, 'deleteArtifact').length, 0)
  assert.equal(setup.failures.length, 1)
})

test('reports retained artifact when deletion fails', async () => {
  const setup = await run({ deleteFail: true })
  assert.equal(calls(setup, 'updateRelease').length, 1)
  assert.equal(setup.failures.length, 1)
})

test('rejects a missing version before creating a release', async () => {
  const setup = await run({ version: '' })
  assert.equal(calls(setup, 'createRelease').length, 0)
  assert.equal(calls(setup, 'deleteArtifact').length, 0)
  assert.equal(setup.failures.length, 1)
})

test('rejects a missing artifact id before creating a release', async () => {
  const setup = await run({ artifactId: '' })
  assert.equal(calls(setup, 'createRelease').length, 0)
  assert.equal(calls(setup, 'deleteArtifact').length, 0)
  assert.equal(setup.failures.length, 1)
})
