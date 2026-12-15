# @datarose/tailwindcss-doctor

Static analysis for Tailwind CSS class groups, class tokens and CSS directives.
The engine reports:

- two classes in the same group and variant that set the same property to
  different values;
- two classes in the same group and variant that compile to the same utility;
- invalid `@apply` utilities, invalid `@tailwind` values, unknown `@screen`
  names, deprecated `@variant` definitions and unknown `@variants` entries;
- blocklisted classes, unknown class variant prefixes, variant order and
  non-canonical class names;
- unused or duplicate `@theme` tokens, undefined CSS variable references,
  missing or empty `@source` paths, missing `@reference` in CSS modules and
  circular `@import` chains.

It does not simulate the cascade and does not claim which class wins. Generated
CSS order decides that. Every finding is non-blocking: no rule fails a build.

This package is part of the [datarose/tailwindcss](https://github.com/datarose-dev/tailwindcss)
distribution. It tracks Tailwind CSS 4.x. See the
[repository README](https://github.com/datarose-dev/tailwindcss#readme) for
installation, usage, versioning, and limitations.

## Library API

The package is a pure library. It does not read files, resolve globs, or parse
CSS. Integrations own discovery and reading, then pass the sources to the
engine.

`tailwindcss build --watch` uses this API with the compiler's design system and
the scanner's file list. The standalone CLI and `tailwind-doctor` binary are not
part of this package.

```ts
import { analyzeSources, formatText } from '@datarose/tailwindcss-doctor'
import { compile } from 'tailwindcss'

let compiler = await compile(css, { base })
let findings = analyzeSources(compiler.__unstable__designSystem, [
  { file: 'src/App.tsx', source: tsx },
])

process.stderr.write(formatText(findings))
```

`analyzeSources(designSystem, sources)` accepts an existing design system and
already-read sources:

```ts
interface Source {
  file: string
  source: string
}
```

It scans quoted class strings, CSS `@apply` lists, CSS directives and CSS
sources and returns `Finding[]`. The design system may come from
`compile(...).__unstable__designSystem` or `__unstable__loadDesignSystem(...)`.
Pass all project CSS sources together so duplicate tokens, variable references
and import cycles are checked across files. Optional `exists` and `resolvePath`
callbacks let an integration check `@source` paths without adding file access to
the library:

```ts
analyzeSources(designSystem, sources, {
  exists: (file) => existsSync(file),
  resolvePath: (fromFile, specifier) => path.resolve(cwd, path.dirname(fromFile), specifier),
})
```

`createDoctorReporter({ designSystem, files, readFile?, onFinding })` keeps the
stateful watch behavior for integrations. It stats each file, reads only files
whose mtime or size changed, deduplicates findings, replaces a file's findings
when it is re-analyzed, and drops deleted files. Cached CSS sources are
re-checked as a graph when a CSS file changes, so a cycle or duplicate token
fix updates every affected file. Read and analysis errors are passed to
`onError` and never thrown, so a doctor failure cannot fail a build. Pass the
compiler's design system and the scanner's file list plus CSS inputs and
imported CSS files to report findings from Vite, PostCSS, webpack, or the CLI.

`formatText(findings)` renders one line per finding. `formatJson(findings)`
returns a stable JSON report with `schemaVersion` and a severity summary.
`scanSource`, `analyzeGroups`, and the `Finding` types are also exported for
integration tests.

## JSON schema

`schemaVersion` is `1`. Findings are stable and sorted by file, line, rule,
classes, then property. `classes` is a list of affected class or token names. It
contains two entries for paired conflict and duplicate findings and one entry
for single-token findings. `suggestion` is present only when a rule has a
concrete replacement.

```json
{
  "schemaVersion": 1,
  "findings": [
    {
      "rule": "property-conflict",
      "severity": "warning",
      "file": "src/App.tsx",
      "line": 12,
      "group": "p-2 p-4",
      "classes": ["p-2", "p-4"],
      "variant": "",
      "property": "padding",
      "message": "`p-2` and `p-4` set `padding` to different values."
    }
  ],
  "summary": {
    "error": 0,
    "warning": 1,
    "info": 0,
    "total": 1
  }
}
```

`variant` is the display prefix shared by both paired classes, such as `hover:`
or the empty string. The engine also compares a JSON-encoded variant signature
internally; that value is not part of the public schema.

## Rules

All rules are non-blocking. Actionable problems use `warning`; equivalent
duplicates, canonical-class suggestions and unused theme tokens use `info`. The
rule identifiers use kebab-case versions of the IntelliSense lint names where an
equivalent exists.

| Rule                         | IntelliSense setting       | Severity  |
| ---------------------------- | -------------------------- | --------- |
| `property-conflict`          | `cssConflict`              | `warning` |
| `equivalent-duplicate`       | —                          | `info`    |
| `invalid-apply`              | `invalidApply`             | `warning` |
| `invalid-variant`            | `invalidVariant`           | `warning` |
| `invalid-tailwind-directive` | `invalidTailwindDirective` | `warning` |
| `deprecated-at-rule`         | `deprecatedAtRule`         | `warning` |
| `invalid-screen`             | `invalidScreen`            | `warning` |
| `used-blocklisted-class`     | `usedBlocklistedClass`     | `warning` |
| `recommended-variant-order`  | `recommendedVariantOrder`  | `warning` |
| `suggest-canonical-classes`  | `suggestCanonicalClasses`  | `info`    |
| `unused-theme-token`         | —                          | `info`    |
| `undefined-css-variable`     | —                          | `warning` |
| `duplicate-theme-token`      | —                          | `warning` |
| `missing-source-path`        | —                          | `warning` |
| `empty-source-glob`          | —                          | `warning` |
| `missing-reference`          | —                          | `warning` |
| `circular-import`            | —                          | `warning` |

### Property conflict

Two classes in the same quoted class group, with the same variant signature,
compile declarations for the same CSS property with different values. The CLI
watch reports the warning and keeps watching.

```html
<div class="p-2 p-4"></div>
```

The doctor does not look at shorthand overlap. `p-2 pt-4` is not reported,
because `padding` and `padding-top` are different properties. Cascade order is
not simulated.

### Equivalent duplicate

Two classes in the same group and variant canonicalize to the same utility.

```html
<div class="p-2 p-[0.5rem]"></div>
```

Equivalence uses Tailwind's canonicalizer with a 16px root font size. Values the
canonicalizer cannot normalize are not reported as duplicates. Arbitrary values
that happen to be invalid are ignored.

### Invalid `@apply`

A `.css` `@apply` token must resolve to a utility in the current design system.
Unknown utilities are reported at the token line with the at-rule as the group.
Custom utilities registered through `@utility` are accepted.

```css
.a {
  @apply p-2 this-class-does-not-exist;
}
```

### Invalid `@tailwind` directive

For v4 projects, `@tailwind utilities` and
`@tailwind utilities source(...)` are valid. `base` and `preflight` point to
`@import "tailwindcss/preflight"`; `components`, `screens` and `variants` point
to `@tailwind utilities`. Other values are reported as invalid.

### Deprecated at-rule

A legacy semicolon form such as `@variant hocus (&:hover, &:focus);` is reported
with a suggestion to use `@custom-variant`. Block forms like
`@variant hover { ... }` are valid and not reported.

### Invalid screen

`@screen <name>` must name a `--breakpoint-*` theme key. Unknown screens include
the closest known breakpoint in the message when one exists.

### Invalid variant

Unknown variant names are reported from legacy `@variants` lists and from class
tokens whose prefix is not a known variant while the base utility is valid.
Valid static, functional, compound and arbitrary variants are accepted.

### Used blocklisted class

Classes listed by `@source not inline(...)` are collected by the compiler in the
design system and reported per class token.

### Recommended variant order

When all variants in a class token are known, the written order is compared with
the compiler's variant order. Reversed orders are reported with the reordered
class as the suggestion.

```html
<div class="hover:focus:uppercase"></div>
```

### Suggest canonical classes

Class tokens that Tailwind's canonicalizer can rewrite are reported with the
canonical form as the suggestion. Root font size is 16px.

```html
<div class="[@media_print]:flex [color:red]/50 mt-[16px]"></div>
```

### Unused theme token

A token declared in a user `@theme` block is reported when nothing references
it. References come from `var(--token)` and `theme(--token)` in CSS sources and
from declarations generated by class candidates in any supplied source.
`@theme default` blocks and `@theme inline` tokens are skipped because their
usage cannot be proven reliably from compiled CSS.

```css
@theme {
  --color-ghost: red;
}
```

### Undefined CSS variable

`var(--name)` and `theme(--name)` are checked against theme tokens, CSS custom
property declarations and `@property` declarations in the supplied CSS sources.
A missing variable with a fallback (`var(--missing, red)`) is not reported, and
Tailwind's generated `--tw-*` variables are ignored. Malformed references such
as `var(color)` are reported.

### Duplicate theme token

The same `--token` declared more than once in user `@theme` blocks is reported
at every later declaration with the first `file:line`. Overrides of Tailwind
defaults are intentional and not reported.

### Missing `@source` path

When `analyzeSources` receives `exists` and `resolvePath` callbacks, every
`@source` path is checked. For globs, the static directory prefix before the
first glob character is checked. Without callbacks only the empty-input case is
reported.

```css
@source "./components"; /* reported when the directory does not exist */
```

### Empty `@source` glob

`@source inline("")` and whitespace-only inline globs are reported.

### Missing `@reference`

A `.module.css` file that uses `@apply`, `@variant`, `@utility`,
`@custom-variant` or `theme()` without `@reference` is reported once at the
first feature. A CSS module that imports Tailwind itself is not reported.

### Circular `@import`

Relative `@import` edges between supplied CSS sources are checked as a graph.
Each file in a cycle gets a finding on the import line that closes the cycle.
External URLs and imports that resolve outside the supplied sources are
ignored.

## How scanning works

The scanner extracts quoted strings (single, double, and static template
literals), splits them on whitespace, and keeps a class group only when at least
two tokens are parseable Tailwind candidates. Template literals containing
`${...}` are skipped entirely. This covers `class` and `className` attributes in
HTML and JSX-like sources.

Single parseable class tokens and tokens with a valid base utility and an
unknown variant prefix are kept for the token-level rules. For `.css` files, the
scanner also reads each `@apply` class list as its own group and scans CSS
directives after masking comments. Separate `@apply` at-rules are never compared
with each other, so `.a { @apply p-2 } .b { @apply p-4 }` does not report a
conflict.

This is conservative, but not a JSX or framework parser. A quoted sentence that
contains two utility-looking words can be treated as a class group. Dynamic
class construction such as `"p-" + size` is not understood. Integrations should
pass template and class-attribute files, not documentation prose.

Known scanner gaps:

- JSX string concatenation is not joined. Each literal in
  `className={'p-2 ' + 'p-4'}` is scanned on its own, so conflicts that span the
  concatenated segments can be missed.
- Vue and Sass `<style>` blocks are not parsed as stylesheets. `@apply` and
  directive scanning only runs for `.css` files, so `<style lang="sass">` is out
  of scope.

Unquoted class attributes are out of scope for this draft.

## Engine notes

The engine uses Tailwind's `__unstable__designSystem`, `parseCandidate`,
`compileAstNodes`, `canonicalizeCandidates`, `parseVariant`, `variants` and
`theme` APIs. It collects declaration properties and values from the compiled
AST and pairs candidates only inside their original quoted group and only when
their variant signatures match. AST nodes for the same variant have the same
wrapper structure, so declarations are compared directly.

Directive rules mirror IntelliSense behavior for v4 CSS: comments are ignored
and message text matches the equivalent IntelliSense diagnostic where possible.
Severities differ because the doctor never fails a build.

Theme and CSS graph rules use a small CSS lexer over supplied `.css` sources:
it masks comments and strings while preserving offsets, parses top-level
`@theme`, `@theme` declarations, `@import`, `@source`, `@reference` and
`@property` at-rules, and builds a relative import graph. Class usage for unused
theme tokens comes from compiling scanned candidates, so `bg-brand` and
`@apply bg-brand` both count as using `--color-brand`. The stateful reporter
caches CSS source text and per-file variable usage; when a CSS file changes it
re-checks the graph and replaces findings for every affected file.

`__unstable__` is an explicit adapter risk: the API may change between Tailwind
releases. The package pins `tailwindcss` as a workspace dependency and follows
the fork's release version.

## Limits

This is a design/prototype engine, not the full product. It intentionally does
not implement:

- shorthand overlap (`p-2` vs `pt-4`) or other cascade simulation;
- baselines or known-safe exceptions;
- SARIF output;
- CSS budget checks;
- framework-specific extractors;
- color contrast;
- autofixes.

CSS graph limits:

- unused token checks skip `@theme default` and `@theme inline` blocks, and
  cannot see dynamic class names built at runtime;
- undefined variable checks only know theme tokens and custom properties from
  the supplied CSS sources; variables defined in external stylesheets or runtime
  code may be reported unless they are declared with a fallback or `--tw-`;
- `@source` path checks only run when the integration supplies callbacks, and
  glob checks only verify the static directory prefix;
- circular import checks only see edges between supplied CSS sources.

It also does not prove that a class group is correct. It reports findings from
the parsed class groups, class tokens and CSS sources, and says nothing about
syntax it cannot parse.

## Phases

1. Draft and lint parity: quoted-string scanner, CSS `@apply` scanning,
   exact property conflict, equivalent duplicate, IntelliSense `cssConflict`
   parity fixtures, and v4 lint rules (`invalidApply`, `invalidVariant`,
   `invalidScreen`, `deprecatedAtRule`, `invalidTailwindDirective`,
   `usedBlocklistedClass`, `recommendedVariantOrder`, `suggestCanonicalClasses`),
   plus theme token and CSS graph checks.
2. Extractors: framework-aware class extraction and dynamic string handling.
3. Rules: shorthand overlap, baseline files, severity configuration, color
   contrast.
4. Integrations: SARIF, CI annotations, autofix proposals.

## License

AGPL-3.0-or-later. See [LICENSE](LICENSE). The upstream Tailwind CSS MIT notice
is preserved in [UPSTREAM-LICENSE](https://github.com/datarose-dev/tailwindcss/blob/master/UPSTREAM-LICENSE).
