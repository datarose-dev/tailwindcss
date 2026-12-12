# @datarose/tailwindcss-cli

The standalone command line interface for building Tailwind CSS stylesheets.

```sh
npm install -D @datarose/tailwindcss-cli
```

This package is part of the [datarose/tailwindcss](https://github.com/datarose-dev/tailwindcss) distribution. It tracks Tailwind CSS 4.x and adds opt-in build-time class name obfuscation. See the [repository README](https://github.com/datarose-dev/tailwindcss#readme) for installation, usage, versioning, and limitations.

## Class conflict reporting

`tailwindcss build --watch` reports class conflicts while it rebuilds. It reuses
the compiler's design system and the scanner's file list, reads only changed
files after the first pass, and prints newly seen findings to stderr.

```sh
npx @datarose/tailwindcss-cli -i src/app.css -o dist/app.css --watch
```

Pass `--no-doctor` to disable the reporting. `--silent` suppresses the warnings.

## License

AGPL-3.0-or-later. See [LICENSE](LICENSE). The upstream Tailwind CSS MIT notice is preserved in [UPSTREAM-LICENSE](https://github.com/datarose-dev/tailwindcss/blob/master/UPSTREAM-LICENSE).
