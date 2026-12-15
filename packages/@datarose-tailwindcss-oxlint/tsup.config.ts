import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['src/index.ts', 'src/config.ts', 'src/css.ts'],
  format: ['esm', 'cjs'],
  shims: true,
  clean: true,
  minify: false,
  dts: true,
  sourcemap: false,
  noExternal: ['@oxlint/plugins'],
})
