# @datarose/tailwindcss-cli

The standalone command line interface for building Tailwind CSS stylesheets.

```sh
npm install -D @datarose/tailwindcss-cli
```

Build a stylesheet:

```sh
pnpm exec tailwindcss --input src/app.css --output dist/app.css
```

Check Tailwind class groups for conflicting or duplicate utilities with the bundled doctor:

```sh
pnpm exec tailwindcss doctor check --css src/app.css --content "src/**/*.{html,tsx}"
```

Run the check as part of a package script, for example after `oxlint`:

```json
{
  "scripts": {
    "lint": "oxlint && tailwindcss doctor check --css src/app.css --content \"src/**/*.{html,tsx}\""
  }
}
```

`tailwindcss doctor --help` lists the doctor options. The check exits `1` when a finding reaches the configured failure severity.

This package is part of the [datarose/tailwindcss](https://github.com/datarose-dev/tailwindcss) distribution. It tracks Tailwind CSS 4.x and adds opt-in build-time class name obfuscation. See the [repository README](https://github.com/datarose-dev/tailwindcss#readme) for installation, usage, versioning, and limitations.

## License

AGPL-3.0-or-later. See [LICENSE](LICENSE). The upstream Tailwind CSS MIT notice is preserved in [UPSTREAM-LICENSE](https://github.com/datarose-dev/tailwindcss/blob/master/UPSTREAM-LICENSE).
