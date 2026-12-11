#!/usr/bin/env bash
set -euo pipefail

# Validate the merged tree of an upstream sync pull request. The base commit is
# the fork state before the merge; anything fork-owned must survive unchanged.
BASE=${1:-origin/master}

cd "$(git rev-parse --show-toplevel)"

failed=false
fail() {
  printf 'error: %s\n' "$*" >&2
  failed=true
}

if matches=$(git grep -nE '^(<<<<<<< |>>>>>>> )' -- . 2>/dev/null); then
  printf '%s\n' "$matches" >&2
  fail 'conflict markers found'
fi

# The root documentation, license and automation are entirely fork-owned.
if ! git diff --quiet "$BASE" -- README.md LICENSE .github; then
  git diff --stat "$BASE" -- README.md LICENSE .github >&2
  fail 'root README.md, LICENSE or .github changed'
fi

# Package and crate documentation is fork-owned wherever the fork already has it.
while IFS= read -r path; do
  if ! git diff --quiet "$BASE" -- "$path"; then
    fail "fork-owned path changed: $path"
  fi
done < <(
  git ls-tree -r --name-only "$BASE" -- packages crates \
    | grep -E '(^|/)(README\.md|LICENSE)$' || true
)

# Every workspace manifest must keep the fork license.
if ! node - <<'JS'
const { execFileSync } = require('node:child_process')

let failed = false
const fail = (message) => {
  console.error(`error: ${message}`)
  failed = true
}

const files = execFileSync(
  'git',
  ['ls-tree', '-r', '--name-only', 'HEAD', '--', 'package.json', 'packages', 'crates'],
  { encoding: 'utf8' },
)
  .split('\n')
  .filter((file) => file === 'package.json' || /^(packages|crates)\/.*\/package\.json$/.test(file))

for (const file of files) {
  const manifest = JSON.parse(execFileSync('git', ['show', `HEAD:${file}`], { encoding: 'utf8' }))
  if (manifest.license !== 'AGPL-3.0-or-later') {
    fail(`${file}: expected license AGPL-3.0-or-later, found ${manifest.license ?? 'none'}`)
  }
}

process.exit(failed ? 1 : 0)
JS
then
  failed=true
fi

# Fork-only automation and documentation must still exist.
for path in \
  .github/workflows/release.yml \
  .github/workflows/cleanup-test-releases.yml \
  .github/workflows/sync-upstream.yml \
  docs/release.md \
  docs/upstream-sync.md \
  scripts/prepare-upstream-pr.sh \
  scripts/release/rename-for-datarose.mjs; do
  if ! git cat-file -e "HEAD:$path" 2>/dev/null; then
    fail "missing fork file: $path"
  fi
done

if [[ "$failed" == true ]]; then
  printf 'Upstream sync invariants failed.\n' >&2
  exit 1
fi

printf 'Upstream sync invariants passed.\n'
