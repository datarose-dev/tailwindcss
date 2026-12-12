module.exports = async function cleanupTestReleases({ github, context, core, env = process.env }) {
  const marker = '<!-- datarose:test-release:v1 -->'
  const tagPattern = /^test-release-[0-9]+-[0-9]+$/
  const releases = await github.paginate(github.rest.repos.listReleases, {
    ...context.repo,
    per_page: 100,
  })
  const candidates = releases.filter(
    (release) =>
      release.draft === true &&
      tagPattern.test(release.tag_name) &&
      (release.body || '').includes(marker),
  )
  const dryRun = env.DRY_RUN !== 'false'
  const results = []

  for (const release of candidates) {
    if (dryRun) {
      results.push(`Would delete: ${release.name} (${release.tag_name})`)
      continue
    }

    const current = await github.rest.repos.getRelease({
      ...context.repo,
      release_id: release.id,
    })
    const live = current.data
    if (
      live.draft !== true ||
      !tagPattern.test(live.tag_name) ||
      !live.body?.includes(marker) ||
      live.tag_name !== release.tag_name
    ) {
      results.push(`Preserved after recheck: ${release.name} (${release.tag_name})`)
      continue
    }

    const refName = `tags/${live.tag_name}`
    let refSha = null
    let tagResult = 'tag absent'
    try {
      const ref = await github.rest.git.getRef({ ...context.repo, ref: refName })
      if (ref.data.object.type === 'commit' && ref.data.object.sha === live.target_commitish) {
        refSha = ref.data.object.sha
      } else {
        tagResult = 'tag preserved (target mismatch or non-commit)'
      }
    } catch (error) {
      if (error.status !== 404) throw error
    }

    await github.rest.repos.deleteRelease({ ...context.repo, release_id: live.id })
    if (refSha) {
      try {
        await github.rest.git.deleteRef({ ...context.repo, ref: refName })
        tagResult = 'owned tag deleted'
      } catch (error) {
        if (error.status !== 404) throw error
        tagResult = 'tag disappeared before deletion'
      }
    }
    results.push(`Deleted: ${live.name} (${live.tag_name}); ${tagResult}`)
  }

  core.summary
    .addHeading(dryRun ? 'Test draft cleanup (dry run)' : 'Test draft cleanup')
    .addList(results.length ? results : ['No matching test drafts'])
  await core.summary.write()
}
