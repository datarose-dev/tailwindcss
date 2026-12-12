#!/usr/bin/env bash
set -euo pipefail

for tarball in dist/datarose-tailwindcss-oxide-*.tgz; do
  case "$tarball" in
    dist/datarose-tailwindcss-oxide-linux-x64-gnu.tgz | dist/datarose-tailwindcss-oxide-wasm32-wasi.tgz) ;;
    *) rm -f "$tarball" ;;
  esac
done
