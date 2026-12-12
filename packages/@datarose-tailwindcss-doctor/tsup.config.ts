import { defineConfig } from 'tsup'

export default defineConfig({
  format: ['esm'],
  clean: true,
  minify: true,
  dts: true,
  entry: ['src/bin.ts', 'src/index.ts'],
})
