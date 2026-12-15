# Rule reference

All rules use the `tailwindcss/` plugin prefix. Recommended severities are shown next to each rule;
`–` means the rule is off in the recommended config.

## consistent-variant-order

Category: consistency · Recommended: warn

Enforce a consistent order for Tailwind CSS variant prefixes.

## enforce-canonical

Category: modernization · Recommended: warn

Enforce canonical Tailwind CSS class names using `canonicalizeCandidates()`.

## enforce-consistent-important-position

Category: consistency · Recommended: warn

Enforce the canonical suffix position of the important `!` modifier.

## enforce-consistent-line-wrapping

Category: consistency · Recommended: –

Enforce class-string print width and classes-per-line budgets.

## enforce-consistent-variable-syntax

Category: consistency · Recommended: warn

Enforce consistent CSS variable syntax (`bg-[var(--color)]` vs `bg-(--color)`).

## enforce-logical

Category: consistency · Recommended: –

Prefer logical (RTL-friendly) CSS properties over physical ones.

## enforce-negative-arbitrary-values

Category: modernization · Recommended: warn

Move the negative sign inside arbitrary value brackets (`-top-[5px]` to `top-[-5px]`).

## enforce-physical

Category: consistency · Recommended: –

Prefer physical CSS properties over logical ones for LTR-only projects.

## enforce-shorthand

Category: consistency · Recommended: warn

Enforce shorthand Tailwind CSS classes when all axes have the same value.

## enforce-sort-order

Category: consistency · Recommended: warn

Enforce the official Tailwind CSS class order.

## max-class-count

Category: design-system · Recommended: –

Enforce a maximum number of Tailwind CSS classes per class string.

## no-arbitrary-value

Category: design-system · Recommended: –

Disallow arbitrary values in Tailwind CSS classes.

## no-borrowed-component-styles

Category: design-system · Recommended: –

Disallow a plain element that rebuilds one of the project's design-system components from its
classes.

## no-conflicting-classes

Category: correctness · Recommended: error

Disallow Tailwind CSS classes that generate conflicting CSS properties.

## no-contradicting-variants

Category: correctness · Recommended: warn

Disallow variant-prefixed classes that are redundant because the base class applies
unconditionally.

## no-dark-without-light

Category: correctness · Recommended: warn

Require a base (light) utility when using `dark:` (or another scheme) variant.

## no-default-palette

Category: design-system · Recommended: –

Disallow colors from Tailwind CSS's default palette in a project that defines its own theme colors.

## no-deprecated-classes

Category: modernization · Recommended: error

Disallow deprecated Tailwind CSS v4 classes.

## no-duplicate-classes

Category: correctness · Recommended: warn

Disallow duplicate Tailwind CSS classes.

## no-dynamic-classes

Category: correctness · Recommended: error

Disallow class names built at runtime, which Tailwind cannot scan and generate CSS for.

## no-hardcoded-colors

Category: design-system · Recommended: warn

Disallow hardcoded color values in Tailwind CSS classes.

## no-restricted-classes

Category: design-system · Recommended: –

Disallow configured specific Tailwind CSS classes or patterns.

## no-unknown-classes

Category: correctness · Recommended: error

Disallow classes and variants that are not defined in the Tailwind CSS design system, with typo
suggestions when a close match exists.

## no-unnecessary-arbitrary-value

Category: modernization · Recommended: warn

Disallow arbitrary values when a named Tailwind class produces the same CSS.

## no-unnecessary-whitespace

Category: consistency · Recommended: warn

Disallow unnecessary whitespace in Tailwind CSS class strings.

## prefer-scale-token

Category: modernization · Recommended: –

Prefer a scale step or theme token that a hardcoded value is numerically equal to.

## prefer-theme-tokens

Category: modernization · Recommended: –

Prefer named theme-token utilities over raw CSS variable references when a matching utility exists.

## used-blocklisted-class

Category: design-system · Recommended: warn

Disallow classes blocked with `@source not` in the Tailwind CSS entry point. The rule reads the
design system's `invalidCandidates` set and reports a class that Tailwind will not generate.

```css
@import 'tailwindcss';
@source not inline("{,hover:}flex");
```

```tsx
// tailwindcss/used-blocklisted-class reports "flex" and "hover:flex".
<div className="flex hover:flex p-2" />
```
