# Release workflow

`.github/workflows/release.yml` builds the datarose-scoped fork on pull requests and optionally publishes it through manual runs (`workflow_dispatch`).

## Pull request dry runs

Pull requests changing `.github/workflows/release.yml`, `packages/@tailwindcss-standalone/scripts/build.ts`, `scripts/release/**`, `scripts/version-packages.mjs`, or `scripts/pack-packages.mjs` run the shared build and packaging job with the fixed test version `4.3.6-datarose.1`. They build, pack, and filter platform packages, but never publish to npm.

Same-repository pull requests and manual runs with `publish: false` create one marked draft GitHub Release per workflow run attempt. The draft contains the available `.tgz` files and links to the build result. Failed builds still create an informational draft, with partial files if any exist; those files are not a complete installable release.

The build job temporarily uploads `npm-package-tarballs` to transfer files to an isolated draft job. The draft job does not check out or execute pull request code. After verifying the draft and its attached filenames and sizes, it deletes that temporary artifact. If transfer or verification fails, the job reports a failure and retains the artifact to avoid losing the files. There is no separate retained artifact after a successful transfer, including for failed builds.

Fork pull requests can build packages but do not create drafts: their tokens cannot write repository releases. Viewing drafts requires repository write access; a draft does not publish packages to a registry.

Manual runs require the workflow to exist on the repository's default branch before `workflow_dispatch` is available. The selected manual version remains configurable.

## Inputs

- `version` — version written into every package (for example `4.3.6` or `4.3.6-datarose.1`).
- `npm_tag` — npm dist-tag, default `latest`.
- `publish` — when true, publishes the packed packages to npm; when false, creates a test draft GitHub Release.

For a prerelease such as `4.3.6-datarose.1`, set `npm_tag` to `next` manually; the default remains `latest`.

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
- Every package must exist on npm and have a trusted publisher configured: package Settings → Trusted Publisher → GitHub Actions, organization/user `datarose-dev`, repository `tailwindcss`, workflow `release.yml`.
- The trusted publisher configuration expires if the first publish is not completed within two days of creating it.
- A brand-new package needs one manual bootstrap publish (`npm login` and `npm publish`), because the trusted publisher setting lives on an existing package.

The pack script removes package versions from tarball filenames. Before upload, the workflow keeps the oxide wrapper and only the exact Linux x64 and WASM platform tarballs; other platform builds are removed for both dry runs and publishes.

## Rust crates

The npm job runs `pnpm run --filter ./crates/node build:platform`, so the Linux x64 native `oxide` binding is built and packed into `@datarose/tailwindcss-oxide-linux-x64-gnu`. Crate names stay upstream-aligned, and `cargo publish` is not automated yet.

## Limitations

- The nonpublishing build and packaging workflow passed in run [48524992091](https://github.com/datarose-dev/tailwindcss/actions/runs/48524992091). Draft creation, cleanup, and npm Trusted Publishing require separate live verification.
- Publishing the first version of each package needs the manual bootstrap described above.
- The release tree is disposable and is not committed back to `master`.
- Cargo publishing and published GitHub Releases are not automated. These drafts are test previews, not production releases.
