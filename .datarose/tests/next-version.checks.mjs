import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { resolveNextVersion } from '../scripts/release/next-version.mjs'

function registry(...versions) {
  return async () => ({
    ok: true,
    json: async () => ({ versions: Object.fromEntries(versions.map((version) => [version, {}])) }),
  })
}

test('increments prerelease sequences numerically and advances stable releases', async () => {
  assert.equal(
    (await resolveNextVersion({ fetchImpl: registry('4.3.6-datarose.1') })).version,
    '4.3.6-datarose.2',
  )
  assert.equal(
    (await resolveNextVersion({ fetchImpl: registry('4.3.6-datarose.9') })).version,
    '4.3.6-datarose.10',
  )
  assert.equal(
    (await resolveNextVersion({ fetchImpl: registry('4.3.6') })).version,
    '4.3.7-datarose.1',
  )
})

test('selects the same unpublished datarose sequence on repeated attempts', async () => {
  const fetchImpl = registry('4.3.6-datarose.1')
  assert.equal((await resolveNextVersion({ fetchImpl })).version, '4.3.6-datarose.2')
  assert.equal((await resolveNextVersion({ fetchImpl })).version, '4.3.6-datarose.2')
})

test('sorts unsorted stable and prerelease versions numerically', async () => {
  assert.equal(
    (await resolveNextVersion({ fetchImpl: registry('4.3.6-datarose.10', '4.3.6-datarose.9') }))
      .version,
    '4.3.6-datarose.11',
  )
  assert.equal(
    (await resolveNextVersion({ fetchImpl: registry('4.3.6-datarose.10', '4.3.6') })).version,
    '4.3.7-datarose.1',
  )
})

test('bumps base and chooses stable or prerelease output', async () => {
  for (let [baseBump, expected] of [
    ['patch', '4.3.7-datarose.1'],
    ['minor', '4.4.0-datarose.1'],
    ['major', '5.0.0-datarose.1'],
  ]) {
    assert.equal(
      (await resolveNextVersion({ baseBump, fetchImpl: registry('4.3.6-datarose.1') })).version,
      expected,
    )
    assert.equal(
      (
        await resolveNextVersion({
          baseBump,
          releaseType: 'stable',
          fetchImpl: registry('4.3.6-datarose.1'),
        })
      ).version,
      expected.replace('-datarose.1', ''),
    )
  }
})

test('promotes prerelease without a base bump and returns matching npm tags', async () => {
  assert.deepEqual(
    await resolveNextVersion({
      fetchImpl: registry('4.3.6-datarose.1'),
      releaseType: 'stable',
    }),
    { version: '4.3.6', npmTag: 'latest' },
  )
  assert.deepEqual(
    await resolveNextVersion({
      fetchImpl: registry('4.3.6'),
      releaseType: 'datarose',
    }),
    { version: '4.3.7-datarose.1', npmTag: 'next' },
  )
})

test('ignores placeholders and other prereleases beside recognized releases', async () => {
  assert.equal(
    (
      await resolveNextVersion({
        fetchImpl: registry('0.0.0-stage.1', '4.3.5-beta.2', '4.3.6-datarose.9', '4.3.6'),
      })
    ).version,
    '4.3.7-datarose.1',
  )
})

test('rejects invalid choices, stable no-op, and unsafe versions', async () => {
  await assert.rejects(
    resolveNextVersion({ baseBump: 'wat', fetchImpl: registry('4.3.6') }),
    /Invalid base bump/,
  )
  await assert.rejects(
    resolveNextVersion({ releaseType: 'wat', fetchImpl: registry('4.3.6') }),
    /Invalid release type/,
  )
  await assert.rejects(
    resolveNextVersion({ releaseType: 'stable', fetchImpl: registry('4.3.6') }),
    /already stable/,
  )
  await assert.rejects(
    resolveNextVersion({ fetchImpl: registry('9007199254740992.0.0') }),
    /unsafe integer/,
  )
  await assert.rejects(
    resolveNextVersion({ fetchImpl: registry('4.3.6-datarose.9007199254740992') }),
    /unsafe integer/,
  )
  await assert.rejects(
    resolveNextVersion({ baseBump: 'patch', fetchImpl: registry('4.3.9007199254740991') }),
    /safe integer/,
  )
  await assert.rejects(
    resolveNextVersion({ fetchImpl: registry('4.3.6-datarose.9007199254740991') }),
    /safe integer/,
  )
})

test('fails closed on network rejection and invalid registry responses', async () => {
  await assert.rejects(
    resolveNextVersion({
      fetchImpl: async () => {
        throw Error('network down')
      },
    }),
    /network down/,
  )
  await assert.rejects(
    resolveNextVersion({ fetchImpl: async () => ({ ok: false, status: 503 }) }),
    /HTTP 503/,
  )
  await assert.rejects(
    resolveNextVersion({
      fetchImpl: async () => ({
        ok: true,
        json: async () => {
          throw Error('invalid JSON')
        },
      }),
    }),
    /invalid JSON/,
  )
  await assert.rejects(
    resolveNextVersion({ fetchImpl: async () => ({ ok: true, json: async () => ({}) }) }),
    /no versions object/,
  )
  await assert.rejects(
    resolveNextVersion({
      fetchImpl: async () => ({ ok: true, json: async () => ({ versions: [] }) }),
    }),
    /no versions object/,
  )
  await assert.rejects(
    resolveNextVersion({ fetchImpl: registry('0.0.0-stage.1', '4.3.6-beta.1') }),
    /no recognized/,
  )
})

test('CLI is deterministic and writes output only after successful selection', () => {
  let dir = mkdtempSync(path.join(os.tmpdir(), 'next-version-'))
  try {
    let preload = path.join(dir, 'fetch.mjs')
    let output = path.join(dir, 'output')
    let summary = path.join(dir, 'summary')
    writeFileSync(
      preload,
      `globalThis.fetch = async () => ({
        ok: true,
        json: async () => ({ versions: { '4.3.6-datarose.9': {}, '4.3.6-datarose.10': {} } }),
      })`,
    )
    let result = spawnSync(
      process.execPath,
      [
        '--import',
        preload,
        new URL('../scripts/release/next-version.mjs', import.meta.url).pathname,
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          BASE_BUMP: 'none',
          RELEASE_TYPE: 'datarose',
          GITHUB_OUTPUT: output,
          GITHUB_STEP_SUMMARY: summary,
        },
      },
    )
    assert.equal(result.status, 0, result.stderr)
    assert.equal(readFileSync(output, 'utf8'), 'version=4.3.6-datarose.11\nnpm_tag=next\n')
    assert.equal(
      readFileSync(summary, 'utf8'),
      'Selected release version: 4.3.6-datarose.11 (npm tag: next)\n',
    )

    let failedOutput = path.join(dir, 'failed-output')
    writeFileSync(preload, `globalThis.fetch = async () => { throw Error('offline') }`)
    result = spawnSync(
      process.execPath,
      [
        '--import',
        preload,
        new URL('../scripts/release/next-version.mjs', import.meta.url).pathname,
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          BASE_BUMP: 'none',
          RELEASE_TYPE: 'datarose',
          GITHUB_OUTPUT: failedOutput,
          GITHUB_STEP_SUMMARY: summary,
        },
      },
    )
    assert.notEqual(result.status, 0)
    assert.equal(
      readFileSync(summary, 'utf8'),
      'Selected release version: 4.3.6-datarose.11 (npm tag: next)\n',
    )
    assert.throws(() => readFileSync(failedOutput, 'utf8'), { code: 'ENOENT' })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
