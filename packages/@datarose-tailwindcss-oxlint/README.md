# @datarose/tailwindcss-oxlint

Tailwind CSS v4 lint rules for [oxlint](https://oxc.rs/docs/guide/usage/linter), plus a
programmatic CSS/theme graph analyzer.

The package is part of the [datarose/tailwindcss](https://github.com/datarose-dev/tailwindcss)
monorepo and is version-aligned with the fork's Tailwind packages. It starts from the MIT-licensed
[`oxlint-tailwindcss`](https://github.com/sergioazoc/oxlint-tailwindcss) 1.17.3 baseline and adds
the diagnostic coverage that the fork's Doctor library established:

- class rules read the project's real Tailwind v4 design system (`@theme`, custom utilities,
  plugins, prefixes), with caching, suggestions and autofixes where oxlint supports them;
- `used-blocklisted-class` reports classes removed with `@source not`;
- the `@datarose/tailwindcss-oxlint/css` entry point checks CSS directives, theme tokens, CSS
  variable references, `@source`/`@reference` usage and circular `@import` graphs.

See [Third-party notices](#third-party-notices) for attribution and licensing.

## Installation

```bash
pnpm add -D oxlint @datarose/tailwindcss-oxlint
```

The package requires a Tailwind CSS v4.1.15+ project and reads its `@tailwindcss/node` engine.

## Quick start

Add the plugin and your Tailwind CSS entry point to `.oxlintrc.json`:

```jsonc
{
  "jsPlugins": ["@datarose/tailwindcss-oxlint"],
  "settings": {
    "tailwindcss": {
      "entryPoint": "src/styles.css",
    },
  },
  "rules": {
    "tailwindcss/no-unknown-classes": "error",
    "tailwindcss/no-conflicting-classes": "error",
    "tailwindcss/used-blocklisted-class": "warn",
    "tailwindcss/enforce-sort-order": "warn",
  },
}
```

`entryPoint` must point at the CSS file that imports Tailwind (for example `@import "tailwindcss"`
in the workspace source tree). Every rule that inspects the design system uses this file.

### Recommended config

Turn on the recommended rule set (the same severities as each rule's `meta.docs.recommended`) with
the config helper:

```ts
import tailwindcss from '@datarose/tailwindcss-oxlint/config'

export default {
  extends: [tailwindcss()],
  settings: {
    tailwindcss: {
      entryPoint: 'src/styles.css',
    },
  },
}
```

`tailwindcss()` returns `{ jsPlugins, rules }` for `extends` and registers the plugin by its
installed absolute path. It intentionally accepts no `entryPoint` option: oxlint drops `settings`
from extended configs, so set `settings.tailwindcss.entryPoint` in the config that is linted.
Use `tailwindcss({ recommended: false })` to register the plugin without enabling the recommended
rules.

A missing or wrong entry point produces one `designSystemUnavailable` diagnostic per file with a
hint; a misspelt setting produces `invalidSetting`.

### Settings

All settings live under `settings.tailwindcss`:

| Setting               | Type                                                   | Description                                                                                                                                     |
| --------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `entryPoint`          | `string \| EntryPointMapping[]`                        | CSS entry point, or an ordered `{ files, use }` glob mapping for monorepos. Relative paths are anchored to the nearest oxlint config directory. |
| `debug`               | `boolean`                                              | Write debug logging to stderr; also enabled by `DEBUG=@datarose/tailwindcss-oxlint`.                                                            |
| `allowUntestedEngine` | `boolean`                                              | Downgrade a newer or drifting Tailwind engine to a one-time warning instead of a fatal diagnostic. Tailwind < 4.1.15 is always fatal.           |
| `rootFontSize`        | `number`                                               | Root font size in pixels for px-to-token conversion. Default `16`.                                                                              |
| `timeout`             | `number`                                               | Design-system load timeout in milliseconds. Default `60000`.                                                                                    |
| `attributes`          | `string[]`                                             | Additional JSX attribute names to scan for classes.                                                                                             |
| `attributePatterns`   | `string[]`                                             | Regex patterns matched against JSX attribute names.                                                                                             |
| `callees`             | `string[]`                                             | Additional class-list helper function names.                                                                                                    |
| `calleeExtractors`    | `Record<string, 'tv' \| 'cva' \| 'classed' \| 'flat'>` | Route custom helper names through a structured extractor.                                                                                       |
| `tags`                | `string[]`                                             | Additional tagged-template names to scan.                                                                                                       |
| `variablePatterns`    | `string[]`                                             | Additional regex patterns for class-holding variable names.                                                                                     |
| `lookupTablePatterns` | `string[]`                                             | Regex patterns for object literals whose values are class strings.                                                                              |
| `exclude`             | `ExtractorExclusions`                                  | Remove built-in attributes, callees, tags or variable patterns.                                                                                 |

Rules also accept an `entryPoint` rule option to override the entry point for that rule.

Example monorepo mapping:

```jsonc
{
  "settings": {
    "tailwindcss": {
      "entryPoint": [
        { "files": "apps/web/**", "use": "apps/web/src/styles.css" },
        { "files": "packages/ui/**", "use": "packages/ui/src/styles.css" },
      ],
    },
  },
}
```

The first matching glob wins.

## Rules

The plugin exposes 28 rules under the `tailwindcss/` prefix. Recommended severities are shown in
parentheses; a dash means the rule is off in the recommended config. See the
[rule reference](./docs/rules.md) for per-rule entries.

| Rule                                    | Category      | Recommended | Description                                                                           |
| --------------------------------------- | ------------- | ----------- | ------------------------------------------------------------------------------------- |
| `no-duplicate-classes`                  | correctness   | warn        | Disallow duplicate Tailwind CSS classes.                                              |
| `no-unknown-classes`                    | correctness   | error       | Disallow classes or variants not defined in the design system, with typo suggestions. |
| `no-conflicting-classes`                | correctness   | error       | Disallow classes that generate conflicting CSS properties.                            |
| `no-deprecated-classes`                 | modernization | error       | Disallow deprecated Tailwind CSS v4 classes.                                          |
| `enforce-canonical`                     | modernization | warn        | Enforce canonical class names using `canonicalizeCandidates()`.                       |
| `enforce-sort-order`                    | consistency   | warn        | Enforce the official Tailwind class order.                                            |
| `enforce-shorthand`                     | consistency   | warn        | Enforce shorthand utilities when all axes have the same value.                        |
| `enforce-logical`                       | consistency   | -           | Prefer logical (RTL-friendly) properties over physical ones.                          |
| `enforce-physical`                      | consistency   | -           | Prefer physical properties over logical ones.                                         |
| `max-class-count`                       | design-system | -           | Enforce a maximum number of classes per class string.                                 |
| `no-restricted-classes`                 | design-system | -           | Disallow configured specific classes or patterns.                                     |
| `no-arbitrary-value`                    | design-system | -           | Disallow arbitrary values in classes.                                                 |
| `enforce-consistent-important-position` | consistency   | warn        | Enforce the canonical suffix position of the important `!` modifier.                  |
| `enforce-negative-arbitrary-values`     | modernization | warn        | Move the negative sign inside arbitrary value brackets.                               |
| `enforce-consistent-variable-syntax`    | consistency   | warn        | Enforce consistent CSS variable syntax (`bg-[var(--color)]` vs `bg-(--color)`).       |
| `no-dark-without-light`                 | correctness   | warn        | Require a base utility when using `dark:` or another scheme variant.                  |
| `no-hardcoded-colors`                   | design-system | warn        | Disallow hardcoded color values in classes.                                           |
| `no-contradicting-variants`             | correctness   | warn        | Disallow variant-prefixed classes that duplicate an unconditional base class.         |
| `consistent-variant-order`              | consistency   | warn        | Enforce a consistent order of variant prefixes.                                       |
| `enforce-consistent-line-wrapping`      | consistency   | -           | Enforce class-string print width and classes-per-line budgets.                        |
| `no-unnecessary-arbitrary-value`        | modernization | warn        | Disallow arbitrary values when a named class produces the same CSS.                   |
| `prefer-theme-tokens`                   | modernization | -           | Prefer named theme-token utilities over raw CSS variable references.                  |
| `prefer-scale-token`                    | modernization | -           | Prefer a scale step or theme token that matches a hardcoded value.                    |
| `no-dynamic-classes`                    | correctness   | error       | Disallow class names built at runtime, which Tailwind cannot scan.                    |
| `no-default-palette`                    | design-system | -           | Disallow default palette colors when the project defines its own theme colors.        |
| `no-borrowed-component-styles`          | design-system | -           | Disallow plain elements that rebuild a design-system component from classes.          |
| `no-unnecessary-whitespace`             | consistency   | warn        | Disallow unnecessary whitespace in class strings.                                     |
| `used-blocklisted-class`                | design-system | warn        | Disallow classes blocked with `@source not` in the Tailwind entry point.              |

`used-blocklisted-class` is the fork addition. It reads the design system's `invalidCandidates`
set, populated by `@source not` rules, and reports a class that Tailwind will not generate. The
rule is enabled in the recommended config at `warn` severity.

### Files and frameworks

Classes are extracted from `className` / `class` attributes, common helpers (`cn()`, `clsx()`,
`cva()`, `tv()`, `twMerge()` and others), `tw` tagged templates, and variables named like
`className`, `classes` or `styles`. Settings can extend the default extraction rules. Any Tailwind
plugin loaded by the entry point is part of the design system.

oxlint only passes JS/TS files to JS plugins. In `.vue`, `.svelte` and `.astro` files, only
`<script>` blocks (and Astro frontmatter) are linted; classes in templates are not. Plain HTML and
CSS files are not linted by oxlint rules; use the CSS analyzer API below for CSS files.

## CSS and theme diagnostics

The `./css` entry point exposes the CSS-side checks as a programmatic API. Use it when you already
have a loaded Tailwind design system and CSS source text — for example from a build plugin,
watch-mode integration or a test harness.

```ts
import { __unstable__loadDesignSystem } from 'tailwindcss'
import { analyzeCss, isCssFile } from '@datarose/tailwindcss-oxlint/css'

let designSystem = await __unstable__loadDesignSystem(css, { base })
let findings = analyzeCss(
  designSystem,
  [{ file: 'src/app.css', source: css }],
  new Set(['--color-used']), // optional: CSS variables used by compiled classes
  {
    resolvePath: (fromFile, specifier) => /* resolve @source/@import paths */,
    exists: (path) => /* check whether a resolved path exists */,
  },
)

for (let finding of findings) {
  console.log(`${finding.file}:${finding.line} ${finding.rule} ${finding.message}`)
}
```

`analyzeCss(designSystem, sources, usedVariables?, options?)` only analyzes files ending in
`.css`. It returns findings sorted by file, line, rule, classes and message.

```ts
interface CssSource {
  file: string
  source: string
}

interface CssFinding {
  rule: CssRule
  severity: 'error' | 'warning' | 'info'
  file: string
  line: number
  group: string
  classes: string[]
  variant: string
  property: string | null
  message: string
  suggestion?: string
}

interface CssAnalyzeOptions {
  exists?: (path: string) => boolean
  resolvePath?: (fromFile: string, specifier: string) => string
}
```

`usedVariables` is the set of CSS custom property names referenced by compiled utility classes.
The caller gathers it from compiled candidates (for example by scanning declarations for
`var(--...)`); the analyzer itself also collects variables referenced by the CSS sources. Theme
tokens are only reported as unused when they are not referenced by either source.

### CSS rules

| Rule                         | Severity | Description                                                                             |
| ---------------------------- | -------- | --------------------------------------------------------------------------------------- |
| `invalid-apply`              | warning  | Report unknown utilities in `@apply` lists.                                             |
| `invalid-variant`            | warning  | Report unknown entries in `@variants` lists.                                            |
| `invalid-tailwind-directive` | warning  | Report removed v3 `@tailwind` directives and unknown values.                            |
| `deprecated-at-rule`         | warning  | Report semicolon `@variant` definitions; use `@custom-variant` instead.                 |
| `invalid-screen`             | warning  | Report `@screen` names missing from theme `--breakpoint-*` tokens, with a suggestion.   |
| `unused-theme-token`         | info     | Report non-`inline`, non-`default` `@theme` tokens not used by CSS or compiled classes. |
| `undefined-css-variable`     | warning  | Report undefined `var()` and `theme()` references, with a suggestion when close.        |
| `duplicate-theme-token`      | warning  | Report duplicate `@theme` tokens and point to the first declaration.                    |
| `missing-source-path`        | warning  | Report `@source` paths that do not exist when `resolvePath`/`exists` are supplied.      |
| `empty-source-glob`          | warning  | Report empty `@source inline(...)` globs.                                               |
| `missing-reference`          | warning  | Report `@apply` in CSS modules without a Tailwind import or `@reference`.               |
| `circular-import`            | warning  | Report circular `@import` chains across analyzed CSS files.                             |

`maskCssComments(source)` is also exported and replaces CSS comments with whitespace while
preserving character offsets and line numbers. CSS findings are non-blocking: the API reports
diagnostics and never throws for user CSS errors.

### Doctor parity

The fork's Doctor rules map onto this package as follows:

| Doctor rule                                | oxlint / CSS equivalent                                   |
| ------------------------------------------ | --------------------------------------------------------- |
| property conflict                          | `tailwindcss/no-conflicting-classes`                      |
| equivalent duplicate                       | `tailwindcss/no-duplicate-classes`                        |
| suggest canonical class                    | `tailwindcss/enforce-canonical`                           |
| recommended variant order                  | `tailwindcss/consistent-variant-order`                    |
| invalid variant prefix                     | `tailwindcss/no-unknown-classes` reports unknown variants |
| used blocklisted class                     | `tailwindcss/used-blocklisted-class`                      |
| invalid `@apply`                           | `css` API `invalid-apply`                                 |
| invalid Tailwind directive                 | `css` API `invalid-tailwind-directive`                    |
| deprecated `@variant`                      | `css` API `deprecated-at-rule`                            |
| invalid `@screen`                          | `css` API `invalid-screen`                                |
| invalid `@variants` entry                  | `css` API `invalid-variant`                               |
| unused/duplicate theme token               | `css` API `unused-theme-token`, `duplicate-theme-token`   |
| undefined CSS variable                     | `css` API `undefined-css-variable`                        |
| missing `@source` path / empty inline glob | `css` API `missing-source-path`, `empty-source-glob`      |
| missing `@reference`                       | `css` API `missing-reference`                             |
| circular `@import`                         | `css` API `circular-import`                               |

The class rules run inside oxlint and support oxlint's normal reporting and autofix flow. The CSS
rules are intentionally exposed through `./css` rather than a synthetic oxlint rule: oxlint JS
plugins only receive JS/TS files. A build integration can call `analyzeCss` with the same design
system and CSS file list it already has.

## Requirements and limitations

- Node.js `^20.19.0 || >=22.12.0`.
- oxlint `>= 1.43.0`; with the editor extension avoid oxlint `1.77.0` (language server crash on JS
  plugin diagnostics, fixed in `1.78.0`).
- Tailwind CSS v4.1.15 or newer with `@tailwindcss/node`.
- Only JS/TS files are passed to oxlint JS plugins; Vue/Svelte/Astro templates and HTML/CSS are not
  linted by the `tailwindcss/*` rules.
- CSS/theme checks do not perform full CSS parsing; they mask comments and strings and use targeted
  at-rule/declaration scanning. `@apply` and the CSS analyzer cover `.css` files.
- `@theme inline` tokens are never reported as unused because their values are substituted into
  generated utilities.
- `missing-reference` is limited to CSS modules (`*.module.css`) using `@apply` without a
  Tailwind import or `@reference`.

## Third-party notices

This package is derived from [`oxlint-tailwindcss`](https://github.com/sergioazoc/oxlint-tailwindcss)
commit `2f0a8ae`, version `1.17.3`, by Sergio Azocar, under the MIT License. The upstream license
text is included in [`LICENSE.upstream`](./LICENSE.upstream); see
[`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).

The fork additions are distributed under AGPL-3.0-or-later; see [`LICENSE`](./LICENSE).
