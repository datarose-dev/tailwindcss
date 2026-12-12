# @datarose/tailwindcss-doctor

Static analysis for Tailwind CSS class groups. The draft reports two things:

- two classes in the same group and variant that set the same property to
  different values;
- two classes in the same group and variant that compile to the same utility.

It does not simulate the cascade and does not claim which class wins. Generated
CSS order decides that.

```sh
npx @datarose/tailwindcss-doctor check --css src/app.css --content "src/**/*.{html,tsx}"
```

The `@datarose/tailwindcss-cli` package wraps the same command:

```sh
pnpm exec tailwindcss doctor check --css src/app.css --content "src/**/*.{html,tsx}"
```

This package is part of the [datarose/tailwindcss](https://github.com/datarose-dev/tailwindcss)
distribution. It tracks Tailwind CSS 4.x. See the
[repository README](https://github.com/datarose-dev/tailwindcss#readme) for
installation, usage, versioning, and limitations.

## Usage

```text
tailwindcss doctor check --css <file> --content <glob> [options]
tailwind-doctor check --css <file> --content <glob> [options]

Options:
  --css <file>       Tailwind CSS entry file
  --content <glob>   Files to scan (repeatable)
  --format <format>  Output format: text (default) or json
  --fail-on <level>  Exit 1 at this severity: error (default), warn, or none
  -h, --help         Show this help
```

Example:

```sh
tailwind-doctor check \
  --css app.css \
  --content "src/**/*.html" \
  --content "src/**/*.tsx" \
  --format text \
  --fail-on error
```

Run it from package scripts through the CLI wrapper, for example after `oxlint`:

```json
{
  "scripts": {
    "lint": "oxlint && tailwindcss doctor check --css src/app.css --content \"src/**/*.{html,tsx}\""
  }
}
```

Text output uses `file:line`:

```text
src/App.tsx:12 error property-conflict p-2 p-4: `p-2` and `p-4` set `padding` to different values.
src/App.tsx:18 info equivalent-duplicate p-2 p-[0.5rem]: `p-2` and `p-[0.5rem]` are equivalent utilities.
```

## Configuration

`doctor.config.json` in the current directory is optional. Command line flags
win over configuration values.

```json
{
  "css": "app.css",
  "content": ["src/**/*.html", "src/**/*.tsx"],
  "format": "text",
  "failOn": "error"
}
```

`content` accepts a string or an array of strings. `failOn` also accepts the
kebab-case key `"fail-on"`.

## Exit codes

| Code | Meaning                                                    |
| ---- | ---------------------------------------------------------- |
| 0    | No findings at or above `--fail-on` (including clean runs) |
| 1    | At least one finding at or above `--fail-on`               |
| 2    | Configuration, file, stylesheet, or runtime error          |

`--fail-on none` always exits 0. Info findings never fail on their own.

## JSON schema

`schemaVersion` is `1`. Findings are stable and sorted by file, line, class
pair, then property.

```json
{
  "schemaVersion": 1,
  "findings": [
    {
      "rule": "property-conflict",
      "severity": "error",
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
    "error": 1,
    "warn": 0,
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
is `error`.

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
are skipped entirely.

This is conservative, but not a JSX or framework parser. A quoted sentence that
contains two utility-looking words can be treated as a class group. Dynamic
class construction such as `"p-" + size` is not understood. Use a content glob
that targets template and class-attribute files, not documentation prose.

Only quoted strings are scanned. Unquoted class attributes and string
concatenation are out of scope for this draft.

## Engine notes

The engine uses Tailwind's `__unstable__loadDesignSystem`, `parseCandidate`, and
`compileAstNodes` APIs. It collects declaration properties and values from the
compiled AST and pairs candidates only inside their original quoted group and
only when their variant signatures match. AST nodes for the same variant have the
same wrapper structure, so declarations are compared directly.

`__unstable__` is an explicit adapter risk: the API may change between Tailwind
releases. The package pins `tailwindcss` as a workspace dependency and follows
the fork's release version.

Stylesheet loading resolves relative CSS imports and the `tailwindcss` (or
`@datarose/tailwindcss`) package. Other bare packages and `@plugin`/`@config`
modules are not supported in this draft; they produce a runtime error (exit 2)
instead of being silently ignored.

## Limits

This is a design/prototype PR, not the full product. The draft intentionally
does not implement:

- shorthand overlap (`p-2` vs `pt-4`) or other cascade simulation;
- baselines or known-safe exceptions;
- SARIF output;
- CSS budget checks;
- framework-specific extractors;
- unused design tokens;
- color contrast;
- autofixes.

It also does not prove that a class group is correct. It reports exact property
conflicts and equivalent duplicates inside quoted groups, and says nothing about
findings it cannot parse.

## Phases

1. Draft: quoted-string scanner, exact property conflict, equivalent duplicate,
   text/JSON output, exit codes, tests.
2. Extractors: framework-aware class extraction and dynamic string handling.
3. Rules: shorthand overlap, baseline files, severity configuration, unused
   tokens, contrast.
4. Integrations: SARIF, CI annotations, autofix proposals.

## License

AGPL-3.0-or-later. See [LICENSE](LICENSE). The upstream Tailwind CSS MIT notice
is preserved in [UPSTREAM-LICENSE](https://github.com/datarose-dev/tailwindcss/blob/master/UPSTREAM-LICENSE).
