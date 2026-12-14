# @datarose/tailwindcss-vite

The Vite plugin for Tailwind CSS, including the opt-in class name obfuscation option.

```sh
npm install -D @datarose/tailwindcss @datarose/tailwindcss-vite
```

This package is part of the [datarose/tailwindcss](https://github.com/datarose-dev/tailwindcss) distribution. It tracks Tailwind CSS 4.x and adds opt-in build-time class name obfuscation. See the [repository README](https://github.com/datarose-dev/tailwindcss#readme) for installation, usage, versioning, and limitations.

## Class conflict reporting

The plugin reports class conflicts as Vite warnings. It reuses the compiler's design system and the scanner's file list, reads only changed files after the first pass, and never fails the build or changes its exit code.

```ts
tailwindcss({ doctor: false })
```

Pass `doctor: false` to disable the warnings. The default is `true`; property conflicts are reported as `warning` severity.

## License

AGPL-3.0-or-later. See [LICENSE](LICENSE). The upstream Tailwind CSS MIT notice is preserved in [UPSTREAM-LICENSE](https://github.com/datarose-dev/tailwindcss/blob/master/UPSTREAM-LICENSE).
