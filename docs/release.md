# Release workflow

`.github/workflows/release.yml` builds the datarose-scoped fork on pull requests and optionally publishes it through manual runs (`workflow_dispatch`).

## Pull request dry runs

Pull requests changing `.github/workflows/release.yml`, `packages/@tailwindcss-standalone/scripts/build.ts`, `scripts/release/**`, `scripts/version-packages.mjs`, or `scripts/pack-packages.mjs` run the shared build and packaging job with the next automatically calculated prerelease version. They build, pack, and filter platform packages, but never publish to npm.

Same-repository pull requests and manual runs with `publish: false` create one marked draft GitHub Release per workflow run attempt. The draft contains the available `.tgz` files and links to the build result. Failed builds still create an informational draft, with partial files if any exist; those files are not a complete installable release.

The build job temporarily uploads `npm-package-tarballs` to transfer files to an isolated draft job. The draft job does not check out or execute pull request code. After verifying the draft and its attached filenames and sizes, it deletes that temporary artifact. If transfer or verification fails, the job reports a failure and retains the artifact to avoid losing the files. There is no separate retained artifact after a successful transfer, including for failed builds.

Fork pull requests can build packages but do not create drafts: their tokens cannot write repository releases. Viewing drafts requires repository write access; a draft does not publish packages to a registry.

Manual runs require the workflow to exist on the repository's default branch before `workflow_dispatch` is available.

## Inputs

- `base_bump` — `none` (default), `patch`, `minor`, or `major`. Controls the numeric base independently of the release type.
- `release_type` — `datarose` (default) or `stable`. Prereleases use `-datarose.N` and the npm `next` tag; stable versions have no suffix and use `latest`.
- `publish` — when true, publishes the packed packages to npm and then creates a versioned GitHub Release; when false, creates a test draft GitHub Release.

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

Dry runs do not reserve or advance a version. Repeated dry runs calculate the same version until a new package version is published. All packed packages receive the same calculated version. Run real releases sequentially from `master`; the workflow's existing concurrency group serializes runs on the same ref, not different refs. The resolver does not synchronize with upstream or decide whether its changes justify a patch, minor, or major bump.

For example, after `4.3.6-datarose.1`, run **Release** on `master` with both choices at their defaults and `publish: false` to inspect `4.3.6-datarose.2`. Set `publish: true` only when ready to publish. Version strings in package manifests do not include a leading `v`.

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

`scripts/release/rename-for-datarose.mjs` performs the rewrite. It:

- refuses to run on a dirty tracked tree;
- only renames packages that exist in this workspace (`@tailwindcss/typography` and other external plugins stay unchanged);
- rewrites imports, `workspace:` dependencies and filter flags;
- rewrites package subpath imports and repository URLs while preserving relative paths and external plugin names;
- removes `playgrounds/*` from the release workspace, because playgrounds depend on published upstream versions and are not released.

Keeping the rename at release time means upstream merges only touch the script rule list when upstream adds a package.

## Publishing

No long-lived npm token is required after bootstrap. The workflow uses npm Trusted Publishing (OIDC): `id-token: write`, `actions/setup-node` with `registry-url`, and `npm publish` for each packed tarball.

Requirements:

- npm CLI 11.5.1 or later and Node 22.14 or later. The workflow uses Node 24.
- The 12 packages in the current release already exist on npm and have a trusted publisher configured: package Settings → Trusted Publisher → GitHub Actions, organization/user `datarose-dev`, repository `tailwindcss`, workflow `release.yml`.
- A package added later needs one manual bootstrap publish (`npm login` and `npm publish`) before its trusted publisher can be configured; the trusted publisher configuration expires if the first publish is not completed within two days of creating it.

The first release, `4.3.6-datarose.1`, was published manually on 2026-12-10 and trusted publishers were configured for all 12 packages. A subsequent workflow run published `4.3.6-datarose.2` through OIDC. npm does not allow deleting the `latest` tag, so it still points at the first prerelease until a stable release supersedes it.

The pack script removes package versions from tarball filenames. Before upload, the workflow keeps the oxide wrapper and only the exact Linux x64 and WASM platform tarballs; other platform builds are removed for both dry runs and publishes.

### Failed and partial publishes

The publisher uses explicit local tarball paths and publishes `@datarose/tailwindcss` last. The core package is the version resolver's completion marker: if publication stops before it, running the same release choices again selects the same unpublished version, including `4.3.6-datarose.2` after a failed first attempt.

Each archive records the build's `GITHUB_SHA` as `gitHead`. A retry skips an existing package version only when its registry metadata matches that commit. A different or missing commit stops publication rather than accepting an unrelated immutable version. Resume a partial release from the same commit; changing the source requires resolving the existing package-version conflict first.

Within one run, the publisher retries a missing package up to three times. It checks the registry after a failed command in case the upload succeeded despite the error. Registry verification failures and permanent authorization errors stop the run; retries do not bypass Trusted Publishing requirements. No workflow is dispatched automatically after a failed run.

### GitHub Releases

After npm publication succeeds, an isolated job transfers the same package archives to a GitHub Release tagged `v<version>` at the build commit. Versions with a prerelease suffix are marked as prereleases; stable versions are marked as stable releases.

The job keeps the release as a draft until its assets are verified. It deletes the transport Actions artifact only after the release is published and verified. Transfer failures retain the artifact for recovery. Existing tags, releases and assets must match the expected source and contents; the job does not overwrite unrelated release data.

This does not backfill releases from earlier workflow runs. The manual test-draft cleanup workflow does not select production version tags or releases.

## Rust crates

The npm job runs `pnpm run --filter ./crates/node build:platform`, so the Linux x64 native `oxide` binding is built and packed into `@datarose/tailwindcss-oxide-linux-x64-gnu`. Crate names stay upstream-aligned, and `cargo publish` is not automated yet.

## Limitations

- The nonpublishing build, draft creation and npm OIDC publication were verified in live runs. Production GitHub Release transfer still requires live verification.
- npm does not allow removing the `latest` dist-tag, so the first prerelease remains on `latest` until a stable release is published.
- The release tree is disposable and is not committed back to `master`.
- Cargo publishing is not automated. Test drafts remain separate from production GitHub Releases.
