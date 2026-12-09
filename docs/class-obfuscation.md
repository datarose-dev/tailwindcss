# Class name obfuscation

This fork can rename class names at build time. The same mapping is applied to
the generated CSS and to static class attributes in the emitted HTML and
JavaScript, so the application keeps working while the original names are no
longer present in the build output.

Obfuscation is opt-in. When it is disabled, the output is byte-for-byte the same
as upstream Tailwind CSS.

## Enabling it

Add the `@obfuscate` at-rule to the CSS entry point:

```css
@import 'tailwindcss';

@obfuscate '*';
```

`@obfuscate` accepts quoted glob patterns. Only matching classes are renamed:

```css
/* Only background and text utilities */
@obfuscate '.bg-*', '.text-*';
```

Use the `not` clause to remove classes from the selection. Exclusions always win,
regardless of directive order:

```css
@obfuscate '*';
@obfuscate not '.js-*', '.external-widget';
```

Patterns match class names, not compound selectors. A leading dot is optional.

## Keys

Names are derived from an HMAC-SHA256 key:

- Without an explicit key, every build gets a random key and therefore a fresh
  set of names.
- With an explicit key, the same class always receives the same name. This is
  useful for reproducible builds and for server/client rendering that must
  agree on class names.

### Vite

```ts
import tailwindcss from '@tailwindcss/vite'

export default {
  plugins: [
    tailwindcss({
      obfuscate: {
        key: 'my-stable-key',
        exclude: ['js-hook'],
      },
    }),
  ],
}
```

Pass `obfuscate: true` for a random key per build, or `obfuscate: false` to
disable the feature explicitly.

### JavaScript API

```ts
import { compile } from '@tailwindcss/node'

let compiler = await compile(css, {
  base: process.cwd(),
  onDependency() {},
  obfuscate: { key: 'my-stable-key' },
})
```

### `tailwind.config.js`

A config file loaded through `@config` can also enable obfuscation and declare
patterns:

```js
export default {
  obfuscate: {
    include: ['*'],
    exclude: ['js-*'],
  },
}
```

The key is intentionally not read from the config file: it is a build option and
belongs to the Vite plugin or the `compile()` call.

## What is rewritten

- Generated Tailwind utilities, including variants such as `hover:bg-red-500`.
- Custom CSS classes, for example `.card` in a stylesheet.
- Static `class` / `className` attributes in HTML.
- Static `class` / `className` values in emitted JavaScript, including object
  properties such as `class: "..."` produced by framework compilers.

Dynamic class expressions are not rewritten. A value such as
`class={isActive ? 'p-4' : 'p-2'}` cannot be resolved at build time, so those
class names would not match the generated CSS. Keep dynamically composed class
names in the `exclude` list, or use static class lists.

## Limitations

- This is build-time deterrence, not encryption or a security boundary. Anyone
  who can read the CSS or the source maps can still infer the styles.
- Source maps can reveal the original selectors. Disable source maps for
  releases where the names must not be recoverable.
- `[class~="..."]` attribute selectors and classes referenced only through DOM
  APIs are not rewritten.
- A random key is per build. Server-rendered and client-rendered output must use
  the same explicit key.
