import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

const require = createRequire(import.meta.url)
const productionRelease = require('../scripts/release/production-release.cjs')
const root = path.resolve(import.meta.dirname, '../..')
const marker = '<!-- datarose:production-release:v1 -->'
const sourceSha = 'a'.repeat(40)

const sha256 = (value) => `sha256:${createHash('sha256').update(value).digest('hex')}`
const ownedDraft = (overrides = {}) => ({
  id: 5,
  tag_name: 'v4.3.6-datarose.2',
  body: marker,
  draft: true,
  prerelease: true,
  target_commitish: sourceSha,
  html_url: 'https://github.test/release/5',
  ...overrides,
})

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
        listReleases: async (input) => {
          calls.push(['listReleases', input.per_page])
          return {
            data: release ? [release, ...(options.duplicateRelease ? [{ ...release }] : [])] : [],
          }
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
      calls.push([
        method === github.rest.repos.listReleases ? 'paginateReleases' : 'paginateAssets',
        input.per_page,
      ])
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
    await productionRelease({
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
      env: setup.env,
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
    release: ownedDraft(),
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
  assert.equal(calls(setup, 'paginateReleases').length, 1)
  assert.equal(setup.failures.length, 0)
})

test('finds draft releases through the paginated releases endpoint', async () => {
  const setup = await run({ release: ownedDraft(), tagExists: true })
  assert.equal(calls(setup, 'paginateReleases').length, 1)
  assert.equal(calls(setup, 'updateRelease').length, 1)
  assert.equal(setup.failures.length, 0)
})

test('rejects ambiguous releases for the same tag', async () => {
  const setup = await run({
    release: ownedDraft(),
    duplicateRelease: true,
    tagExists: true,
  })
  assert.equal(calls(setup, 'createRelease').length, 0)
  assert.equal(calls(setup, 'uploadReleaseAsset').length, 0)
  assert.equal(calls(setup, 'updateRelease').length, 0)
  assert.equal(calls(setup, 'deleteArtifact').length, 0)
  assert.equal(setup.failures.length, 1)
})

test('only the manual master publisher receives npm OIDC access', () => {
  const workflow = readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8')
  const publisher = workflow.split('\n  publish-npm:')[1].split('\n  draft-preview:')[0]
  assert.equal(workflow.match(/id-token: write/g)?.length, 1)
  assert.match(publisher, /id-token: write/)
  assert.ok(
    publisher.includes(
      "github.event_name == 'workflow_dispatch' && inputs.publish && github.ref == 'refs/heads/master'",
    ),
  )
  assert.match(publisher, /artifact-ids: \$\{\{ needs\.npm-packages\.outputs\.artifact_id \}\}/)
  assert.doesNotMatch(publisher, /pnpm install|run build|contents: write/)
  assert.match(workflow, /needs\.publish-npm\.result == 'success'/)
})

test('downloads only the published artifact into a flat directory', () => {
  const workflow = readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8')
  const downloadStep = workflow.slice(
    workflow.indexOf('  production-release:'),
    workflow.indexOf('      - name: Publish GitHub release'),
  )
  assert.match(downloadStep, /artifact-ids: \$\{\{ needs\.npm-packages\.outputs\.artifact_id \}\}/)
  assert.match(downloadStep, /merge-multiple: true/)
  assert.doesNotMatch(downloadStep, /name: npm-package-tarballs/)
})

test('accepts an already published release without republishing it', async () => {
  const setup = await run({
    release: ownedDraft({
      draft: false,
    }),
  })
  assert.equal(calls(setup, 'updateRelease').length, 0)
  assert.equal(calls(setup, 'uploadReleaseAsset').length, 0)
  assert.equal(calls(setup, 'deleteArtifact').length, 1)
  assert.equal(setup.failures.length, 0)
})

test('fails safely and retains the artifact on invalid input or release data', async () => {
  const cases = [
    ['unowned release', { release: ownedDraft({ body: 'unrelated' }) }],
    [
      'wrong source release',
      { release: ownedDraft({ target_commitish: 'b'.repeat(40) }), tagExists: true },
    ],
    ['wrong source tag', { tagExists: true, tagObject: { type: 'commit', sha: 'b'.repeat(40) } }],
    [
      'mismatched asset digest',
      {
        release: ownedDraft(),
        assets: [
          {
            name: 'pkg-a.tgz',
            size: Buffer.byteLength('contents-a'),
            digest: `sha256:${'0'.repeat(64)}`,
          },
        ],
      },
    ],
    [
      'missing asset digest',
      {
        release: ownedDraft(),
        assets: [{ name: 'pkg-a.tgz', size: Buffer.byteLength('contents-a'), digest: null }],
      },
    ],
    [
      'wrong asset size',
      {
        release: ownedDraft(),
        assets: [{ name: 'pkg-a.tgz', size: Buffer.byteLength('contents-a') + 1 }],
      },
    ],
    [
      'unrelated release asset',
      {
        release: ownedDraft(),
        assets: [
          {
            name: 'unrelated.tgz',
            size: Buffer.byteLength('other'),
            digest: sha256('other'),
          },
        ],
      },
    ],
    [
      'duplicate release asset',
      {
        release: ownedDraft(),
        assets: [
          { name: 'pkg-a.tgz', size: Buffer.byteLength('contents-a') },
          { name: 'pkg-a.tgz', size: Buffer.byteLength('contents-a') },
        ],
      },
    ],
    ['incomplete published release', { release: ownedDraft({ draft: false }), assets: [] }],
    ['failed artifact download', { downloadResult: 'failure' }],
    ['no archives', { archives: {} }],
    ['missing version', { version: '' }],
    ['missing artifact id', { artifactId: '' }],
    ['failed upload', { uploadFail: true }, { createRelease: 1, uploadReleaseAsset: 1 }],
    [
      'failed publication',
      { updateFail: true },
      { createRelease: 1, uploadReleaseAsset: 2, updateRelease: 1 },
    ],
    [
      'failed final verification',
      { corruptAfterPublish: true },
      { createRelease: 1, uploadReleaseAsset: 2, updateRelease: 1 },
    ],
  ]

  for (const [name, options, expected = {}] of cases) {
    const setup = await run(options)
    assert.equal(setup.failures.length, 1, name)
    for (const operation of [
      'createRelease',
      'uploadReleaseAsset',
      'updateRelease',
      'deleteArtifact',
    ]) {
      assert.equal(
        calls(setup, operation).length,
        expected[operation] ?? 0,
        `${name}: ${operation}`,
      )
    }
  }
})

test('reports artifact deletion failure after successful release verification', async () => {
  const setup = await run({ deleteFail: true })
  assert.equal(calls(setup, 'createRelease').length, 1)
  assert.equal(calls(setup, 'uploadReleaseAsset').length, 2)
  assert.equal(calls(setup, 'updateRelease').length, 1)
  assert.equal(calls(setup, 'deleteArtifact').length, 1)
  assert.equal(setup.failures.length, 1)
})
