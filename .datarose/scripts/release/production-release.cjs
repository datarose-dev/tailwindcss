const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

module.exports = async function productionRelease({ github, context, core, env = process.env }) {
  const marker = '<!-- datarose:production-release:v1 -->'
  const version = env.RELEASE_VERSION || ''
  const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/
  const artifactId = Number(env.ARTIFACT_ID)
  const prerelease = version.includes('-')
  const tag = `v${version}`

  if (!versionPattern.test(version)) {
    core.setFailed(
      `No exact published version was provided; artifact ${env.ARTIFACT_ID || '(none)'} retained.`,
    )
    return
  }
  if (!Number.isSafeInteger(artifactId) || artifactId < 1) {
    core.setFailed('No valid transport artifact id was provided; no artifact was deleted.')
    return
  }
  if (env.ARTIFACT_DOWNLOAD_RESULT !== 'success') {
    core.setFailed(`Artifact ${artifactId} download failed; the artifact is retained.`)
    return
  }

  const assets = fs
    .readdirSync('release-assets', { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.tgz'))
    .map((entry) => {
      const file = path.join('release-assets', entry.name)
      const data = fs.readFileSync(file)
      return {
        file,
        name: entry.name,
        size: data.length,
        digest: `sha256:${crypto.createHash('sha256').update(data).digest('hex')}`,
      }
    })
  if (assets.length === 0) {
    core.setFailed(`Artifact ${artifactId} contains no release archives; the artifact is retained.`)
    return
  }

  const runUrl = `${context.serverUrl}/${context.repo.owner}/${context.repo.repo}/actions/runs/${context.runId}`
  const body = [
    marker,
    `Published from ${runUrl}.`,
    '',
    `Version: ${version}`,
    `Source commit: ${context.sha}`,
    '',
    `Archives (${assets.length}): ${assets.map((asset) => asset.name).join(', ')}`,
  ].join('\n')
  const listAssets = async (releaseId) =>
    github.paginate(github.rest.repos.listReleaseAssets, {
      ...context.repo,
      release_id: releaseId,
      per_page: 100,
    })
  const checkAssets = async (releaseId, allowMissing = false) => {
    const expected = new Map(assets.map((asset) => [asset.name, asset]))
    const found = new Set()
    for (const actual of await listAssets(releaseId)) {
      const asset = expected.get(actual.name)
      if (!asset) throw new Error(`Release has unrelated asset ${actual.name}`)
      if (found.has(actual.name)) throw new Error(`Release has duplicate asset ${actual.name}`)
      found.add(actual.name)
      if (actual.size !== asset.size) throw new Error(`${actual.name} size mismatch`)
      if (typeof actual.digest !== 'string' || actual.digest !== asset.digest) {
        throw new Error(`${actual.name} digest mismatch or missing`)
      }
    }
    const missing = assets.filter((asset) => !found.has(asset.name))
    if (!allowMissing && missing.length) {
      throw new Error(`Release is missing assets: ${missing.map((asset) => asset.name).join(', ')}`)
    }
    return missing
  }
  const checkTag = async () => {
    try {
      const ref = await github.rest.git.getRef({ ...context.repo, ref: `tags/${tag}` })
      if (ref.data.object.type !== 'commit' || ref.data.object.sha !== context.sha) {
        throw new Error(`Tag ${tag} does not point at source commit ${context.sha}`)
      }
      return true
    } catch (error) {
      if (error.status === 404) return false
      throw error
    }
  }

  try {
    const matches = (
      await github.paginate(github.rest.repos.listReleases, {
        ...context.repo,
        per_page: 100,
      })
    ).filter((release) => release.tag_name === tag)
    if (matches.length > 1) throw new Error(`Multiple releases use tag ${tag}`)
    let release = matches[0] || null
    const tagExists = await checkTag()
    if (!release) {
      if (tagExists) {
        throw new Error(
          `Tag ${tag} already exists without an owned release; refusing to overwrite it`,
        )
      }
      release = (
        await github.rest.repos.createRelease({
          ...context.repo,
          tag_name: tag,
          target_commitish: context.sha,
          name: tag,
          body,
          draft: true,
          prerelease,
          make_latest: 'false',
        })
      ).data
    } else {
      if (!(release.body || '').includes(marker)) {
        throw new Error(`Release ${tag} is not owned by this workflow; refusing to modify it`)
      }
      if (release.target_commitish !== context.sha) {
        throw new Error(`Release ${tag} targets ${release.target_commitish}, not ${context.sha}`)
      }
      if (release.prerelease !== prerelease) {
        throw new Error(`Release ${tag} has a different prerelease identity`)
      }
    }

    if (!release.draft && !tagExists)
      throw new Error(`Published release ${tag} has no matching tag`)
    const missing = release.draft ? await checkAssets(release.id, true) : []
    for (const asset of missing) {
      await github.rest.repos.uploadReleaseAsset({
        ...context.repo,
        release_id: release.id,
        name: asset.name,
        data: fs.readFileSync(asset.file),
        headers: {
          'content-type': 'application/gzip',
          'content-length': asset.size,
        },
      })
    }
    await checkAssets(release.id)

    if (release.draft) {
      release = (
        await github.rest.repos.updateRelease({
          ...context.repo,
          release_id: release.id,
          draft: false,
          prerelease,
          make_latest: prerelease ? 'false' : 'true',
        })
      ).data
    }
    const published = (
      await github.rest.repos.getRelease({ ...context.repo, release_id: release.id })
    ).data
    if (
      published.draft !== false ||
      published.tag_name !== tag ||
      published.prerelease !== prerelease ||
      published.target_commitish !== context.sha ||
      !(published.body || '').includes(marker)
    ) {
      throw new Error('Published release metadata verification failed')
    }
    if (!(await checkTag())) throw new Error(`Published tag ${tag} is missing`)
    await checkAssets(release.id)
    await github.rest.actions.deleteArtifact({ ...context.repo, artifact_id: artifactId })
  } catch (error) {
    core.setFailed(`Release publication failed; artifact ${artifactId} retained. ${error.message}`)
  }
}
