# Release workflow

`.github/workflows/release.yml` builds the datarose-scoped fork on pull requests and optionally publishes it through manual runs (`workflow_dispatch`).

## Pull request dry runs

Pull requests changing the release workflow, preparation workflow, prepared-version record, release scripts, or standalone build run the shared build and packaging job. When a prepared version exists, they build that exact version. Before the first preparation, previews calculate the next prerelease in the disposable checkout. They never publish to npm.

Manual runs on `master` with `publish: false` create one marked draft GitHub Release per workflow run attempt. The draft contains the available `.tgz` files and links to the build result. Failed builds still create an informational draft, with partial files if any exist; those files are not a complete installable release.

The build job temporarily uploads `npm-package-tarballs` to transfer files to an isolated draft job. The draft job does not check out or execute pull request code. After verifying the draft and its attached filenames and sizes, it deletes that temporary artifact. If transfer or verification fails, the job reports a failure and retains the artifact to avoid losing the files. There is no separate retained artifact after a successful transfer, including for failed builds.

All pull requests retain build artifacts in Actions. Only manual runs on `master` can create drafts. Viewing drafts requires repository write access; a draft does not publish packages to a registry.

Manual runs require the workflow to exist on the repository's default branch before `workflow_dispatch` is available.

## Preparing a release

Run **Prepare release** (`.github/workflows/prepare-release.yml`) manually on
`master`. It opens one preparation PR with a `chore(release): <version>` commit,
synchronized npm package versions, and a `release-version.json` record. Source
package names stay upstream-aligned; `workspace:` dependencies stay workspace
references and resolve to the synchronized versions when packed. The private root
tooling package, playgrounds, integration fixtures, and internal example plugin
are not release packages. Cargo versions are outside this npm release process.

Preparation inputs:

- `base_bump` — `none` (default), `patch`, `minor`, or `major`. Controls the numeric base independently of the release type.
- `release_type` — `datarose` (default) or `stable`. Prereleases use `-datarose.N` and the npm `next` tag; stable versions have no suffix and use `latest`.

No version string or npm tag needs to be typed. The resolver reads published versions of `@datarose/tailwindcss` from npm, not the upstream version in the source manifests or a dist-tag. It selects the highest stable or `-datarose.N` version and calculates the next version:

| Highest published version | `base_bump` | `release_type` | Result              |
| ------------------------- | ----------- | -------------- | ------------------- |
| `4.3.6-datarose.1`        | `none`      | `datarose`     | `4.3.6-datarose.2`  |
| `4.3.6-datarose.9`        | `none`      | `datarose`     | `4.3.6-datarose.10` |
| `4.3.6-datarose.2`        | `none`      | `stable`       | `4.3.6`             |
| `4.3.6`                   | `none`      | `datarose`     | `4.3.7-datarose.1`  |
| `4.3.6-datarose.2`        | `patch`     | `datarose`     | `4.3.7-datarose.1`  |
| `4.3.6-datarose.2`        | `minor`     | `datarose`     | `4.4.0-datarose.1`  |
| `4.3.6-datarose.2`        | `major`     | `stable`       | `5.0.0`             |

`none` plus `stable` fails if the highest published version is already stable; select a numeric bump instead. Registry errors or missing usable version metadata stop the run rather than guessing a version. Other prerelease suffixes, including bootstrap placeholders, are not release baselines.

Merge the preparation PR before publishing. **Release** has only the `publish`
input: `false` (default) creates a test draft; `true` publishes to npm. Publication
requires the committed preparation record and matching package versions, and runs
only from `master`. It never calculates a new version or bumps manifests again.

A PR opened using `GITHUB_TOKEN` does not automatically trigger other PR
workflows. Run CI manually for the preparation branch when needed, and run a
nonpublishing **Release** after merging to inspect its packages.
The repository must allow GitHub Actions to create pull requests in
**Settings → Actions → General → Workflow permissions**.

Dry runs do not publish or advance the registry baseline. Repeated builds of a
prepared commit use its recorded version. Run releases sequentially from
`master`. The resolver does not synchronize with upstream or decide whether
changes justify a patch, minor, or major bump.

For example, after `4.3.6-datarose.1`, run **Prepare release** with both choices
at their defaults. Review and merge its `4.3.6-datarose.2` PR. Run **Release**
with `publish: false` to inspect that version, then `publish: true` when ready.
Version strings in package manifests do not include a leading `v`.

## Cleaning up test drafts

Run `.github/workflows/cleanup-test-releases.yml` manually. Its default `dry_run: true` lists matching drafts without deleting anything. Set `dry_run` to `false` to delete them.

Cleanup only selects drafts with both the `<!-- datarose:test-release:v1 -->` body marker and a `test-release-<run-id>-<attempt>` tag. It rechecks each draft before deletion and removes an associated tag only when it still points to that draft's recorded commit. Published releases, ordinary version tags, and unmarked drafts are not selected. Missing tags are harmless: draft creation does not require an existing Git tag.

There is no scheduled cleanup or age limit. Manual dispatch becomes available after this workflow exists on the default branch.

## Package names

The release tree is rewritten on the runner, not in `master`:

- `tailwindcss` → `@datarose/tailwindcss`
- `@tailwindcss/vite` → `@datarose/tailwindcss-vite`
- `@tailwindcss/cli` → `@datarose/tailwindcss-cli`
- `@tailwindcss/postcss` → `@datarose/tailwindcss-postcss`
- and the rest of the workspace packages, including the platform `oxide` packages.

`.datarose/scripts/release/rename-for-datarose.mjs` performs the rewrite. It:

- refuses to run on a dirty tracked tree;
- only renames packages that exist in this workspace (`@tailwindcss/typography` and other external plugins stay unchanged);
- rewrites imports, `workspace:` dependencies and filter flags;
- rewrites package subpath imports and repository URLs while preserving relative paths and external plugin names;
- removes `playgrounds/*` from the release workspace, because playgrounds depend on published upstream versions and are not released.

Keeping the rename at release time means upstream merges only touch the script rule list when upstream adds a package.

## Publishing

If a preparation branch was pushed but PR creation failed, verify its diff and open a PR manually against `master`. Do not overwrite the branch.

No long-lived npm token is required after bootstrap. The workflow uses npm Trusted Publishing (OIDC): `id-token: write`, `actions/setup-node` with `registry-url`, and `npm publish` for each packed tarball.

Requirements:

- npm CLI 11.5.1 or later and Node 22.14 or later. The workflow uses Node 24.
- The 12 packages in the current release already exist on npm and have a trusted publisher configured: package Settings → Trusted Publisher → GitHub Actions, organization/user `datarose-dev`, repository `tailwindcss`, workflow `release.yml`.
- A package added later needs one manual bootstrap publish (`npm login` and `npm publish`) before its trusted publisher can be configured; the trusted publisher configuration expires if the first publish is not completed within two days of creating it.

The first release, `4.3.6-datarose.1`, was published manually on 2026-12-10 and trusted publishers were configured for all 12 packages. The OIDC publish path has not yet been exercised by a real release. npm does not allow deleting the `latest` tag, so it points at this prerelease until a stable release supersedes it.

The pack script removes package versions from tarball filenames. Before upload, the workflow keeps the oxide wrapper and only the exact Linux x64 and WASM platform tarballs; other platform builds are removed for both dry runs and publishes.

### Failed and partial publishes

The publisher uses explicit local tarball paths and publishes `@datarose/tailwindcss` last. Retry **Release** from the same prepared commit after a failed or partial publish; the committed record keeps the version unchanged, including `4.3.6-datarose.2`. Do not prepare another release to retry the existing one. The core package remains the preparation resolver's registry baseline, so incomplete publication does not advance it.

Each archive records the build's `GITHUB_SHA` as `gitHead`. A retry skips an existing package version only when its registry metadata matches that commit. A different or missing commit stops publication rather than accepting an unrelated immutable version. Resume a partial release from the same commit; changing the source requires resolving the existing package-version conflict first.

Within one run, the publisher retries a missing package up to three times. It checks the registry after a failed command in case the upload succeeded despite the error. Registry verification failures and permanent authorization errors stop the run; retries do not bypass Trusted Publishing requirements. No workflow is dispatched automatically after a failed run.

### GitHub Releases

Only the isolated npm job receives OIDC access. Both publishing jobs download the exact build artifact by ID. Protect `master` with required reviews and restrict workflow changes before enabling publication.

After npm publication succeeds, an isolated job transfers the same package archives to a GitHub Release tagged `v<version>` at the build commit. Versions with a prerelease suffix are marked as prereleases; stable versions are marked as stable releases.

The job keeps the release as a draft until its assets are verified. It deletes the transport Actions artifact only after the release is published and verified. Transfer failures retain the artifact for recovery. Existing tags, releases and assets must match the expected source and contents; the job does not overwrite unrelated release data.

This does not backfill releases from earlier workflow runs. The manual test-draft cleanup workflow does not select production version tags or releases.

## Rust crates

The npm job runs `pnpm run --filter ./crates/node build:platform`, so the Linux x64 native `oxide` binding is built and packed into `@datarose/tailwindcss-oxide-linux-x64-gnu`. Crate names stay upstream-aligned, and `cargo publish` is not automated yet.

## Limitations

- The nonpublishing build and packaging workflow and draft creation were verified in live runs. The OIDC publish path still requires a live verification.
- npm does not allow removing the `latest` dist-tag, so the first prerelease remains on `latest` until a stable release is published.
- Package versions are committed through the preparation PR. Scope rewriting and build outputs remain disposable and are not committed back to `master`.
- Cargo publishing is not automated.
