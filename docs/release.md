# Release workflow

`.github/workflows/release.yml` builds and optionally publishes the datarose-scoped fork. It is manual only (`workflow_dispatch`).

## Inputs

- `version` — version written into every package (for example `4.3.6` or `4.3.6-datarose.1`).
- `npm_tag` — npm dist-tag, default `latest`.
- `publish` — when true, publishes the packed packages; when false, only uploads them as artifacts.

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
- removes `playgrounds/*` from the release workspace, because playgrounds depend on published upstream versions and are not released.

Keeping the rename at release time means upstream merges only touch the script rule list when upstream adds a package.

## Publishing

npm publishing needs an `NPM_TOKEN` repository secret with publish rights for the `@datarose` scope. The workflow uses `pnpm publish` and publishes from:

- `./packages/*`
- `./crates/node`
- `./crates/node/npm/linux-x64-gnu`
- `./crates/node/npm/wasm32-wasi`

Only the Linux x64 and WASM oxide packages are built by this workflow. Publishing more platforms requires extending the Rust build matrix first; do not publish empty platform packages.

## Rust crates

The npm job runs `pnpm run --filter ./crates/node build:platform`, so the Linux x64 native `oxide` binding is built and packed into `@datarose/tailwindcss-oxide-linux-x64-gnu`. Crate names stay upstream-aligned, and `cargo publish` is not automated yet.

## Limitations

- The workflow has not been executed in this repository; registry credentials are not configured.
- The release tree is disposable and is not committed back to `master`.
- The npm tarballs are also uploaded as the `npm-package-tarballs` artifact when `publish` is false.
