# datarose/tailwindcss

> [!IMPORTANT]
> This is not the official Tailwind CSS repository. Use [tailwindlabs/tailwindcss](https://github.com/tailwindlabs/tailwindcss) unless you specifically need the additions described here.

`datarose/tailwindcss` is a maintained downstream distribution of [Tailwind CSS](https://tailwindcss.com/) 4.x. It follows upstream releases and carries a small set of datarose-specific additions, currently opt-in build-time class name obfuscation and fork release automation.

The fork is upstream-first: framework behavior, defaults, and output stay aligned, and every addition is documented in this README. When the current additions are disabled, the generated output matches upstream. The source tree keeps the upstream package names so that inbound upstream changes merge cleanly; release builds are rewritten and published under the `@datarose` npm scope, for example `@datarose/tailwindcss` and `@datarose/tailwindcss-vite`.

Jump to [Get started](#get-started) for installation, or read [How it differs from upstream](#how-it-differs-from-upstream) first.

- [How it differs from upstream](#how-it-differs-from-upstream)
- [Supported platforms](#supported-platforms)
- [Get started](#get-started)
  - [Install the packages](#install-the-packages)
  - [Vite](#vite)
  - [PostCSS](#postcss)
  - [CLI](#cli)
- [Usage](#usage)
  - [Class conflict reporting](#class-conflict-reporting)
  - [Class name obfuscation](#class-name-obfuscation)
  - [Stable keys](#stable-keys)
  - [JavaScript API](#javascript-api)
  - [Configuration file](#configuration-file)
- [Versioning and releases](#versioning-and-releases)
- [Upstream sync](#upstream-sync)
- [Known issues and limitations](#known-issues-and-limitations)
- [Contributing](#contributing)
- [Security](#security)

## How it differs from upstream

| Area                  | Upstream Tailwind CSS            | This fork                                                                                      |
| --------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------- |
| Framework behavior    | Baseline                         | Upstream baseline; identical output when the current additions are disabled                    |
| Fork additions        | None                             | Currently class name obfuscation and fork release automation; further additions may come later |
| Class names in builds | Original utility names           | Opt-in rename of generated utilities, custom classes, and static class attributes              |
| npm packages          | `tailwindcss`, `@tailwindcss/*`  | Released as `@datarose/tailwindcss`, `@datarose/tailwindcss-*`                                 |
| Source repository     | Official                         | Downstream fork; upstream package names are kept in source                                     |
| Releases              | Upstream release process         | Fork versioning, Linux x64 and WASM native builds, draft previews, npm Trusted Publishing      |
| Updates               | Upstream maintains the framework | Inbound sync from `tailwindlabs/tailwindcss`, reviewed through a pull request                  |

Fork changes are kept opt-in where possible and documented here. The project continues to track upstream, so the baseline framework is expected to follow the latest synced upstream state; additions are reviewed separately from upstream code.

Obfuscation is build-time deterrence, not a security boundary. See [Known issues and limitations](#known-issues-and-limitations) before relying on it.

## Supported platforms

| Component                                                                                   | Supported in release builds                                           |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| JavaScript packages (`tailwindcss`, `vite`, `postcss`, `cli`, `node`, and related packages) | Any platform the upstream package supports; no native binary required |
| `@datarose/tailwindcss-oxide` native binding                                                | Linux x64 with glibc                                                  |
| `@datarose/tailwindcss-oxide-wasm32-wasi`                                                   | WebAssembly (`wasm32-wasip1-threads`)                                 |

> [!NOTE]
> macOS, Windows, Linux ARM, musl, Android, and FreeBSD native `oxide` packages are not built by the release workflow yet. The source workspace still contains their manifests, so install logs on other platforms can show unsupported-platform warnings.

## Get started

> [!NOTE]
> The `@datarose` packages are published on npm. The first release is `4.3.6-datarose.1`. npm requires a `latest` tag, so it currently points at this prerelease until the first stable fork release; pin the exact version or use the `next` tag if that matters to you.

The framework documentation at [tailwindcss.com](https://tailwindcss.com/docs) applies unchanged. Only the package names and the obfuscation options differ.

### Install the packages

```sh
pnpm add -D @datarose/tailwindcss @datarose/tailwindcss-vite
```

Install `@datarose/tailwindcss-postcss` instead of the Vite package when your build uses PostCSS.

### Vite

```ts
// vite.config.ts
import tailwindcss from '@datarose/tailwindcss-vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [tailwindcss()],
})
```

```css
/* src/app.css */
@import '@datarose/tailwindcss';
```

### PostCSS

```js
// postcss.config.mjs
export default {
  plugins: {
    '@datarose/tailwindcss-postcss': {},
  },
}
```

```css
/* src/app.css */
@import '@datarose/tailwindcss';
```

### CLI

```sh
npx @datarose/tailwindcss-cli -i src/app.css -o dist/app.css --minify
```

`tailwindcss build --watch` also reports class conflicts while it rebuilds. It
reuses the compiler's design system and the scanner's file list, reads only
changed files after the first pass, and prints newly seen findings to stderr.
Pass `--no-doctor` to disable the reporting, or `--silent` to suppress the
warnings.

## Usage

### Class conflict reporting

The Vite, PostCSS, and webpack plugins report class conflicts as build warnings. Reporting reuses the compiler's design system and the scanner's file list, reads only changed files after the first pass, and never fails the build or changes its exit code. Property conflicts are reported as `warning` severity.

Reporting is enabled by default. Disable it with the plugin's `doctor` option:

```ts
tailwindcss({ doctor: false })
```

```js
// postcss.config.mjs
export default {
  plugins: {
    '@datarose/tailwindcss-postcss': { doctor: false },
  },
}
```

```js
// webpack.config.js
{
  loader: '@datarose/tailwindcss-webpack',
  options: { doctor: false },
}
```

The CLI reports the same findings during `--watch`; use `--no-doctor` there.

### Class name obfuscation

Obfuscation is opt-in. Add the `@obfuscate` at-rule to the CSS entry point:

```css
@import '@datarose/tailwindcss';

@obfuscate '*';
```

Only matching classes are renamed. A leading dot is optional, and quoted glob patterns select the classes:

```css
/* Rename background and text utilities only */
@obfuscate '.bg-*', '.text-*';
```

Use the `not` clause to remove classes from the selection. Exclusions always win, regardless of directive order:

```css
@obfuscate '*';
@obfuscate not '.js-*', '.external-widget';
```

Patterns match class names, not compound selectors.

The same mapping is applied to the generated CSS and to static `class` and `className` attributes in emitted HTML and JavaScript, so the application keeps working while the original names disappear from the build output.

| Output                                                                                                  | Rewritten |
| ------------------------------------------------------------------------------------------------------- | --------- |
| Generated utilities, including variants such as `hover:bg-red-500`                                      | Yes       |
| Custom CSS classes such as `.card`                                                                      | Yes       |
| Static `class` and `className` attributes in HTML                                                       | Yes       |
| Static `class` and `className` values in emitted JavaScript, including `class: "..."` object properties | Yes       |
| Dynamically composed class expressions                                                                  | No        |

Dynamic values such as `class={isActive ? 'p-4' : 'p-2'}` cannot be resolved at build time. Keep those names in the `exclude` list, or use static class lists.

### Stable keys

Names are derived from an HMAC-SHA256 key:

- Without an explicit key, every build gets a random key and a fresh set of names.
- With an explicit key, the same class always receives the same name. This is required for reproducible builds and for server-rendered and client-rendered output that must agree.

```ts
// vite.config.ts
import tailwindcss from '@datarose/tailwindcss-vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    tailwindcss({
      obfuscate: {
        key: 'my-stable-key',
        exclude: ['js-hook'],
      },
    }),
  ],
})
```

Pass `obfuscate: true` for a random key per build, or `obfuscate: false` to disable the feature explicitly. The key is a build option; it is intentionally not read from `tailwind.config.js`.

### JavaScript API

```ts
import { compile } from '@datarose/tailwindcss-node'

const compiler = await compile(css, {
  base: process.cwd(),
  onDependency() {},
  obfuscate: { key: 'my-stable-key' },
})
```

### Configuration file

A config file loaded through `@config` can enable obfuscation and declare patterns:

```js
export default {
  obfuscate: {
    include: ['*'],
    exclude: ['js-*'],
  },
}
```

## Versioning and releases

Fork versions follow the upstream `major.minor` line and add a fork-specific prerelease suffix:

| Release type                                      | Example                        | npm dist-tag |
| ------------------------------------------------- | ------------------------------ | ------------ |
| Fork prerelease for an upstream line              | `4.3.6-datarose.1`, `.2`, `.3` | `next`       |
| First stable release, at the next upstream stable | `4.3.6`                        | `latest`     |
| Later fork prerelease for that stable             | `4.3.7-datarose.1`             | `next`       |

A version is never reused. The first release is `4.3.6-datarose.1` on the `next` tag. Because npm does not allow deleting the `latest` tag, it points at this prerelease until the first stable fork release supersedes it.

Release builds are produced by `.github/workflows/release.yml`. Pull requests from this repository that change the release scripts or the standalone build run a read-only build and retain the packed tarballs in Actions. Manual previews on `master` create marked draft GitHub Releases. Actual npm publishing is a manual, non-default workflow dispatch that uses npm Trusted Publishing (OIDC) instead of a long-lived token.

The **Prepare release** workflow calculates versions from the published fork versions and opens a `chore(release): <version>` PR with synchronized package versions. By default, it increments `datarose.N`; after a stable release, it starts the next patch's `datarose.1`. Choose the numeric base bump (`none`, `patch`, `minor`, or `major`) and release type (`datarose` or `stable`) separately. After merging that PR, run **Release** to build or publish the committed version without another bump. The npm tag follows the version automatically; no version string is required.

See [docs/release.md](docs/release.md) for the full process, bootstrap requirements, and cleanup of test drafts. Successful npm publication triggers a verified GitHub Release. Rust crate publishing remains manual.

## Upstream sync

The fork tracks `tailwindlabs/tailwindcss` through the manually dispatched **Sync upstream** workflow. It prepares a merge from a chosen upstream commit, opens a pull request against `master`, and leaves the merge to a reviewer. Merge the sync pull request with a merge commit, not a squash, so upstream history is preserved.

The workflow restores `README.md`, `LICENSE`, `.github/`, and `.datarose/` from the fork's `master` before merging, so fork-specific documentation and automation are not overwritten. Fork automation, its tests and the upstream script guard live in [`.datarose/`](.datarose/README.md). The upstream MIT license notice is stored in `UPSTREAM-LICENSE`.

See [docs/upstream-sync.md](docs/upstream-sync.md) for the exact behavior, conflict handling, and local fixture tests.

## Known issues and limitations

- **Obfuscation is deterrence, not encryption.** Anyone who can read the CSS or the source maps can still infer the styles. Disable source maps for releases where class names must not be recoverable.
- **Dynamic class expressions are not rewritten.** Values computed at runtime do not match the generated CSS unless they are excluded or written as static class lists.
- **Attribute selectors are not rewritten.** `[class~="..."]` selectors and classes referenced only through DOM APIs keep the original names.
- **A random key is per build.** Server-rendered and client-rendered output must share an explicit key.
- **Native platform coverage is limited.** Only Linux x64 glibc and WASM `oxide` binaries are built.
- **The release tree is disposable.** Rewriting for the `@datarose` scope happens on the runner and is never committed back to `master`.

## Contributing

This repository uses [mise](https://mise.jdx.dev/) for tool versions, pnpm for the workspace, and Cargo for the Rust crates.

```sh
mise install
pnpm install
pnpm run build
pnpm run lint
pnpm test
```

Run focused tests while developing; `pnpm test` runs the Cargo tests and the full Vitest suite. Open pull requests against `master` and include the verification you ran. Fork-specific changes should stay small and separate from upstream code so that inbound syncs remain reviewable.

## Security

Class obfuscation is not a security control and must not be used to protect secrets. It only makes utility names harder to read in production output.

Report a vulnerability in the fork's own code through the repository's **Security** tab using a private advisory. Report vulnerabilities in Tailwind CSS itself to the upstream project. Do not open a public issue for a security-sensitive report.

## License & Acknowledgments

This repository is released under the [GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later)](LICENSE). The upstream Tailwind CSS MIT license notice is preserved in [UPSTREAM-LICENSE](UPSTREAM-LICENSE).

This project would not exist without [Tailwind Labs](https://github.com/tailwindlabs) and the creators and contributors of [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss). The framework, its documentation, and most of this codebase are their work; this fork adds release tooling and opt-in build-time class obfuscation.

Copyright (C) 2026 datarose-dev
