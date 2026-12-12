const fs = require('fs')
const path = require('path')

module.exports = async function previewRelease({ github, context, core, env = process.env }) {
  const marker = '<!-- datarose:test-release:v1 -->'
  const tag = `test-release-${context.runId}-${env.RUN_ATTEMPT}`
  const files = []
  const walk = (directory) => {
    if (!fs.existsSync(directory)) return
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name)
      if (entry.isDirectory()) walk(file)
      else if (entry.isFile() && entry.name.endsWith('.tgz')) files.push(file)
    }
  }
  walk('preview-assets')

  const assets = files.map((file) => ({
    file,
    name: path.basename(file),
    size: fs.statSync(file).size,
  }))
  const artifactId = Number(env.ARTIFACT_ID)
  const artifactIdValid =
    env.ARTIFACT_ID === '' || (Number.isSafeInteger(artifactId) && artifactId > 0)
  const hasArtifact = env.ARTIFACT_ID !== '' && artifactIdValid
  const downloadFailed = hasArtifact && env.ARTIFACT_DOWNLOAD_RESULT !== 'success'
  const noDownloadedFiles = hasArtifact && assets.length === 0
  const success = env.BUILD_RESULT === 'success'
  const runUrl = `${context.serverUrl}/${context.repo.owner}/${context.repo.repo}/actions/runs/${context.runId}`
  const transferStatus = !hasArtifact
    ? 'No transport artifact was created.'
    : downloadFailed
      ? `Artifact ${artifactId} download failed; the artifact is retained.`
      : noDownloadedFiles
        ? `Artifact ${artifactId} downloaded without archives; the artifact is retained.`
        : `Artifact ${artifactId} downloaded; retained until draft assets are verified.`
  const body = [
    marker,
    success
      ? 'Test draft preview. This release is not published.'
      : 'Build failed or was cancelled. This informational draft may contain partial archives and is not installable.',
    '',
    `Build conclusion: ${env.BUILD_RESULT}`,
    `Workflow run: ${runUrl}`,
    `Archive transfer: ${transferStatus}`,
    '',
    assets.length
      ? `Archives available for transfer (${assets.length}): ${assets.map((asset) => asset.name).join(', ')}`
      : 'No archives were produced or available for transfer.',
    '',
    'This draft exists for testing only. Do not publish it.',
  ].join('\n')
  const release = await github.rest.repos.createRelease({
    ...context.repo,
    tag_name: tag,
    target_commitish: context.sha,
    name: `Test draft ${context.runId}.${env.RUN_ATTEMPT}`,
    body,
    draft: true,
    prerelease: true,
  })
  let artifactStatus = hasArtifact ? 'retained pending verification' : 'not created'
  const writeSummary = async () => {
    await core.summary
      .addHeading(`Test draft: ${release.data.html_url || tag}`)
      .addLink(release.data.html_url || tag, release.data.html_url || runUrl)
      .addList([
        `Build: ${env.BUILD_RESULT}`,
        `Archives: ${assets.length}`,
        `Artifact: ${artifactStatus}`,
      ])
      .write()
  }

  if (downloadFailed || noDownloadedFiles) {
    artifactStatus = `retained; ${transferStatus}`
    await writeSummary()
    core.setFailed(`Draft created; ${transferStatus}`)
    return
  }
  if (!artifactIdValid || (success && (!hasArtifact || assets.length === 0))) {
    artifactStatus = hasArtifact ? 'retained; no valid archives' : 'no valid artifact'
    await writeSummary()
    core.setFailed('Draft created; successful build has no valid artifact archives.')
    return
  }

  try {
    for (const asset of assets) {
      await github.rest.repos.uploadReleaseAsset({
        ...context.repo,
        release_id: release.data.id,
        name: asset.name,
        data: fs.readFileSync(asset.file),
        headers: { 'content-type': 'application/gzip', 'content-length': asset.size },
      })
    }
    const metadata = await github.rest.repos.getRelease({
      ...context.repo,
      release_id: release.data.id,
    })
    if (
      metadata.data.draft !== true ||
      metadata.data.tag_name !== tag ||
      !(metadata.data.body || '').includes(marker) ||
      metadata.data.target_commitish !== context.sha
    ) {
      throw new Error('Draft metadata verification failed; retaining temporary artifact.')
    }
    const listed = await github.paginate(github.rest.repos.listReleaseAssets, {
      ...context.repo,
      release_id: release.data.id,
      per_page: 100,
    })
    const uploaded = listed.filter((actual) =>
      assets.some((expected) => expected.name === actual.name && expected.size === actual.size),
    )
    const verified =
      uploaded.length === assets.length &&
      assets.every((expected) =>
        uploaded.some((actual) => expected.name === actual.name && expected.size === actual.size),
      )
    if (assets.length && !verified) {
      throw new Error('Draft asset verification failed; retaining temporary artifact.')
    }
    if (hasArtifact) {
      try {
        await github.rest.actions.deleteArtifact({
          ...context.repo,
          artifact_id: artifactId,
        })
        artifactStatus = 'deleted after asset verification'
      } catch (error) {
        artifactStatus = 'retained; deletion failed'
        core.setFailed(
          `Draft assets verified; artifact deletion failed and artifact remains. ${error.message}`,
        )
      }
    }
    await writeSummary()
  } catch (error) {
    artifactStatus = hasArtifact ? 'retained; draft verification failed' : 'none'
    await writeSummary()
    core.setFailed(
      `Draft created; metadata/assets were not verified. ${hasArtifact ? 'Artifact retained.' : 'No artifact existed.'} ${error.message}`,
    )
  }
}
