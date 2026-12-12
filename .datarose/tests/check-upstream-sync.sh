#!/usr/bin/env bash
set -euo pipefail

root=$(git rev-parse --show-toplevel)
checker="$root/.datarose/scripts/upstream/check-upstream-sync.sh"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
git clone --quiet --shared -- "$root" "$tmp/repo"
cd "$tmp/repo"

workflow=.github/workflows/sync-upstream.yml
base=$(git rev-parse HEAD)

reject() {
  local output
  if output=$(bash "$checker" "$base" 2>&1) || [[ "$output" != *"$1"* ]]; then
    printf 'Expected rejection: %s\n%s\n' "$1" "$output" >&2
    exit 1
  fi
}

bash "$checker" "$base"

# Mimic the producer's target-only edit, without running a remote sync.
sed -E -i "/^      target:$/,/^        type:/{s/^(        default: )[0-9a-f]{40}/\1$base/;}" "$workflow"
[[ -n $(git diff -- "$workflow") ]]
bash "$checker" "$base"

printf '\n# unrelated workflow edit\n' >> "$workflow"
reject 'only the upstream target default may change'
git restore -- "$workflow"

sed -E -i '/^      target:$/,/^        type:/{s/^(        default: )[0-9a-f]{40}/\1not-a-commit/;}' "$workflow"
reject 'only the upstream target default may change'
git restore -- "$workflow"

printf '\nchanged fork documentation\n' >> packages/tailwindcss/README.md
reject 'fork-owned path changed: packages/tailwindcss/README.md'
printf 'Upstream sync validator regression checks passed.\n'
