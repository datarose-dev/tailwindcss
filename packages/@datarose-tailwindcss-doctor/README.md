# @datarose/tailwindcss-doctor

Static analysis for Tailwind CSS class groups. The engine reports two things:

- two classes in the same group and variant that set the same property to
  different values;
- two classes in the same group and variant that compile to the same utility.

It does not simulate the cascade and does not claim which class wins. Generated
CSS order decides that.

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

It scans quoted class groups and CSS `@apply` lists and returns `Finding[]`. The
design system may come from `compile(...).__unstable__designSystem` or
`__unstable__loadDesignSystem(...)`.

`createDoctorReporter({ designSystem, files, readFile?, onFinding })` keeps the
stateful watch behavior for integrations. It stats each file, reads only files
whose mtime or size changed, deduplicates findings, replaces a file's findings
when it is re-analyzed, and drops deleted files. Read and analysis errors are
passed to `onError` and never thrown, so a doctor failure cannot fail a build.
Pass the compiler's design system and the scanner's file list to report
conflicts from Vite, PostCSS, webpack, or the CLI.

`formatText(findings)` renders one line per finding. `formatJson(findings)`
returns a stable JSON report with `schemaVersion` and a severity summary.
`scanSource`, `analyzeGroups`, and the `Finding` types are also exported for
integration tests.

## JSON schema

`schemaVersion` is `1`. Findings are stable and sorted by file, line, class
pair, then property.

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

`variant` is the display prefix shared by both classes, such as `hover:` or the
empty string. The engine also compares a JSON-encoded variant signature
internally; that value is not part of the public schema.

## Rules

### Property conflict

Two classes in the same quoted class group, with the same variant signature,
compile declarations for the same CSS property with different values. Severity
is `warning`, matching the default IntelliSense `cssConflict` severity. The CLI
watch reports the warning and keeps watching.

```html
<div class="p-2 p-4"></div>
```

The doctor does not look at shorthand overlap. `p-2 pt-4` is not reported,
because `padding` and `padding-top` are different properties. Cascade order is
not simulated.

### Equivalent duplicate

Two classes in the same group and variant canonicalize to the same utility.
Severity is `info`.

```html
<div class="p-2 p-[0.5rem]"></div>
```

Equivalence uses Tailwind's canonicalizer with a 16px root font size. Values the
canonicalizer cannot normalize are not reported as duplicates. Arbitrary values
that happen to be invalid are ignored.

## How scanning works

The scanner extracts quoted strings (single, double, and static template
literals), splits them on whitespace, and keeps a group only when at least two
tokens are parseable Tailwind candidates. Template literals containing `${...}`
are skipped entirely. This covers `class` and `className` attributes in HTML and
JSX-like sources.

For `.css` files, the scanner also reads each `@apply` class list as its own
group. Separate `@apply` at-rules are never compared with each other, so
`.a { @apply p-2 } .b { @apply p-4 }` does not report a conflict.

This is conservative, but not a JSX or framework parser. A quoted sentence that
contains two utility-looking words can be treated as a class group. Dynamic
class construction such as `"p-" + size` is not understood. Integrations should
pass template and class-attribute files, not documentation prose.

Known scanner gaps:

- JSX string concatenation is not joined. Each literal in
  `className={'p-2 ' + 'p-4'}` is scanned on its own, so conflicts that span the
  concatenated segments can be missed.
- Vue and Sass `<style>` blocks are not parsed as stylesheets. `@apply` scanning
  only runs for `.css` files, so `<style lang="sass">` is out of scope.

Unquoted class attributes are out of scope for this draft.

## Engine notes

The engine uses Tailwind's `__unstable__designSystem`, `parseCandidate`,
`compileAstNodes`, and `canonicalizeCandidates` APIs. It collects declaration
properties and values from the compiled AST and pairs candidates only inside
their original quoted group and only when their variant signatures match. AST
nodes for the same variant have the same wrapper structure, so declarations are
compared directly.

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
- unused design tokens;
- color contrast;
- autofixes.

It also does not prove that a class group is correct. It reports exact property
conflicts and equivalent duplicates inside quoted groups and CSS `@apply` lists,
and says nothing about findings it cannot parse.

## Phases

1. Draft: quoted-string scanner, CSS `@apply` scanning, exact property conflict,
   equivalent duplicate, library API, text/JSON formatting, IntelliSense
   `cssConflict` parity fixtures.
2. Extractors: framework-aware class extraction and dynamic string handling.
3. Rules: shorthand overlap, baseline files, severity configuration, unused
   tokens, contrast.
4. Integrations: SARIF, CI annotations, autofix proposals.

## License

AGPL-3.0-or-later. See [LICENSE](LICENSE). The upstream Tailwind CSS MIT notice
is preserved in [UPSTREAM-LICENSE](https://github.com/datarose-dev/tailwindcss/blob/master/UPSTREAM-LICENSE).
