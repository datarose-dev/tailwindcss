#!/usr/bin/env bash
set -euo pipefail

SCRIPT=$(cd "$(dirname "$0")/.." && pwd)/scripts/upstream/prepare-upstream-pr.sh
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }
setup() {
  local n=$1
  mkdir -p "$TMP/$n/upstream" "$TMP/$n/local"
  git -C "$TMP/$n/upstream" init -q -b main --object-format=sha1
  git -C "$TMP/$n/local" init -q -b master --object-format=sha1
  for repo in "$TMP/$n/upstream" "$TMP/$n/local"; do
    git -C "$repo" config user.name 'Fixture Author'
    git -C "$repo" config user.email fixture@example.com
    git -C "$repo" config commit.gpgsign false
  done
  cd "$TMP/$n/local"
  mkdir .github
  printf 'repository README\n' > README.md
  printf 'repository license\n' > LICENSE
  printf 'repository workflow\n' > .github/workflow.yml
  mkdir -p .github/workflows
  cat > .github/workflows/sync-upstream.yml <<'EOF'
name: Sync upstream
on:
  workflow_dispatch:
    inputs:
      target:
        description: "Upstream commit"
        default: c2bfe3538e4b69762358c48b502a5449cf016872 # sync target
        type: string
      unrelated:
        default: keep-this
jobs:
  sync:
    runs-on: ubuntu-latest
EOF
  printf 'other protected file\n' > .github/keep.txt
  printf 'local base\n' > local.txt
  mkdir -p packages/example crates/example
  printf 'local package readme\n' > packages/example/README.md
  printf 'local package license\n' > packages/example/LICENSE
  printf 'local crate readme\n' > crates/example/README.md
  printf 'local crate license\n' > crates/example/LICENSE
  git add .
  git commit -qm repository-base
  cd "$TMP/$n/upstream"
  mkdir .github
  printf 'upstream base\n' > README.md
  printf 'upstream license\n' > LICENSE
  printf 'upstream workflow\n' > .github/workflow.yml
  printf 'base\n' > source.txt
  mkdir -p packages/example crates/example
  printf 'upstream package readme\n' > packages/example/README.md
  printf 'upstream package license\n' > packages/example/LICENSE
  printf 'upstream crate readme\n' > crates/example/README.md
  printf 'upstream crate license\n' > crates/example/LICENSE
  git add .
  git commit -qm upstream-base
  cd "$TMP/$n/local"
  git remote add upstream "$TMP/$n/upstream"
  git config url."$TMP/$n/upstream".insteadOf https://github.com/tailwindlabs/tailwindcss.git
  git fetch -q --no-tags upstream main:refs/remotes/upstream/main
  git merge --allow-unrelated-histories --no-commit --no-ff upstream/main >/dev/null 2>&1 || true
  git checkout --ours -- README.md LICENSE .github source.txt
  git add -A
  git commit -qm imported-baseline
  printf 'owned README\n' > README.md
  printf 'owned license\n' > LICENSE
  printf 'owned workflow\n' > .github/workflow.yml
  printf 'owned package readme\n' > packages/example/README.md
  printf 'owned package license\n' > packages/example/LICENSE
  printf 'owned crate readme\n' > crates/example/README.md
  printf 'owned crate license\n' > crates/example/LICENSE
  git add .
  git commit -qm repository-customizations
  git remote add origin "$TMP/$n/origin.git"
  git init -q --bare --object-format=sha1 "$TMP/$n/origin.git"
  git push -q origin master
  git fetch -q origin
  git branch upstream upstream/main
  git remote set-url upstream "$TMP/$n/upstream"
}
upstream_commit() {
  cd "$1/upstream"
  shift
  eval "$*"
  git add -A
  git commit -qm test-update
  git rev-parse HEAD
}
run() {
  local repo=$1 target=$2
  cd "$repo/local"
  bash "$SCRIPT" "$target"
}

setup clean
CLEAN_TARGET=$(upstream_commit "$TMP/clean" "printf 'changed\\n' > source.txt; printf 'fresh MIT\\n' > LICENSE; printf 'new\\n' > new.txt; rm .github/workflow.yml; printf 'new workflow\\n' > .github/added.yml; printf 'changed package readme\\n' > packages/example/README.md; printf 'changed package license\\n' > packages/example/LICENSE; printf 'changed crate readme\\n' > crates/example/README.md; printf 'changed crate license\\n' > crates/example/LICENSE; mkdir -p packages/newexample; printf 'new upstream readme\\n' > packages/newexample/README.md")
OUT=$(run "$TMP/clean" "$CLEAN_TARGET")
[[ "$OUT" == *'prepared=true'* ]] || fail 'clean sync output'
[[ $(git -C "$TMP/clean/local" show HEAD^:README.md) == 'owned README' ]] || fail 'local ancestry'
[[ $(git -C "$TMP/clean/local" show HEAD:README.md) == 'owned README' ]] || fail 'protected README'
[[ $(git -C "$TMP/clean/local" show HEAD:LICENSE) == 'owned license' ]] || fail 'protected LICENSE'
[[ $(git -C "$TMP/clean/local" show HEAD:.github/workflow.yml) == 'owned workflow' ]] || fail 'protected workflow'
[[ ! -e "$TMP/clean/local/.github/added.yml" ]] || fail 'protected added file'
[[ $(git -C "$TMP/clean/local" show HEAD:UPSTREAM-LICENSE) == 'fresh MIT' ]] || fail 'upstream MIT'
[[ $(git -C "$TMP/clean/local" show HEAD:source.txt) == changed ]] || fail 'upstream source'
WORKFLOW=$(git -C "$TMP/clean/local" show HEAD:.github/workflows/sync-upstream.yml)
[[ "$WORKFLOW" == *"default: $CLEAN_TARGET"* ]] || fail 'sync target default not updated'
[[ "$WORKFLOW" == *"default: $CLEAN_TARGET # sync target
        type: string"* ]] || fail 'inline comment or following line damaged'
[[ "$WORKFLOW" == *'default: keep-this'* ]] || fail 'unrelated workflow default changed'
[[ "$WORKFLOW" == *'runs-on: ubuntu-latest'* ]] || fail 'unrelated workflow content changed'
[[ $(git -C "$TMP/clean/local" show HEAD:.github/keep.txt) == 'other protected file' ]] || fail 'other protected file changed'
[[ $(git -C "$TMP/clean/local" show HEAD:packages/example/README.md) == 'owned package readme' ]] || fail 'protected package README'
[[ $(git -C "$TMP/clean/local" show HEAD:packages/example/LICENSE) == 'owned package license' ]] || fail 'protected package LICENSE'
[[ $(git -C "$TMP/clean/local" show HEAD:crates/example/README.md) == 'owned crate readme' ]] || fail 'protected crate README'
[[ $(git -C "$TMP/clean/local" show HEAD:crates/example/LICENSE) == 'owned crate license' ]] || fail 'protected crate LICENSE'
[[ $(git -C "$TMP/clean/local" show HEAD:packages/newexample/README.md) == 'new upstream readme' ]] || fail 'new upstream package README not imported'

setup equal-default
TARGET=$(upstream_commit "$TMP/equal-default" "printf 'target\\n' > source.txt")
git -C "$TMP/equal-default/local" fetch -q --no-tags upstream main:refs/remotes/upstream/main
sed -i "s/default: c2bfe3538e4b69762358c48b502a5449cf016872 # sync target/default: $TARGET # sync target/" "$TMP/equal-default/local/.github/workflows/sync-upstream.yml"
git -C "$TMP/equal-default/local" add .github/workflows/sync-upstream.yml
git -C "$TMP/equal-default/local" commit -qm pre-set-target-default
WORKFLOW_BEFORE=$(git -C "$TMP/equal-default/local" show HEAD:.github/workflows/sync-upstream.yml)
OUT=$(run "$TMP/equal-default" "$TARGET")
[[ "$OUT" == *'prepared=true'* ]] || fail 'equal-default sync failed'
[[ $(git -C "$TMP/equal-default/local" show HEAD:.github/workflows/sync-upstream.yml) == "$WORKFLOW_BEFORE" ]] || fail 'equal target default bytes changed'

BEFORE_NOOP=$(git -C "$TMP/clean/local" rev-parse HEAD)
OUT=$(run "$TMP/clean" "$CLEAN_TARGET")
[[ "$OUT" == *'prepared=false'* ]] || fail 'no-op'
[[ $(git -C "$TMP/clean/local" rev-parse HEAD) == "$BEFORE_NOOP" ]] || fail 'no-op changed HEAD'

setup main-input
MAIN_TARGET=$(upstream_commit "$TMP/main-input" "printf 'main target\\n' > source.txt")
OUT=$(run "$TMP/main-input" main)
[[ "$OUT" == *'prepared=true'* ]] || fail 'main input did not prepare sync'
[[ $(git -C "$TMP/main-input/local" show HEAD:.github/workflows/sync-upstream.yml) == *"default: $MAIN_TARGET"* ]] || fail 'main input default not resolved to SHA'

setup conflict
TARGET=$(upstream_commit "$TMP/conflict" "printf 'upstream conflict\\n' > source.txt")
printf 'local conflict\n' > "$TMP/conflict/local/source.txt"
git -C "$TMP/conflict/local" commit -qam local-source-change
if run "$TMP/conflict" "$TARGET"; then fail 'source conflict accepted'; fi
[[ $(git -C "$TMP/conflict/local" branch --show-current) == master ]] || fail 'conflict branch not aborted'

setup rewind
TARGET=$(upstream_commit "$TMP/rewind" "printf 'changed\\n' > source.txt")
git -C "$TMP/rewind/local" fetch -q --no-tags upstream main:refs/remotes/upstream/main
OLDER=$(git -C "$TMP/rewind/local" rev-parse upstream/main^)
git -C "$TMP/rewind/local" branch -f upstream "$TARGET"
if run "$TMP/rewind" "$OLDER"; then fail 'mirror rewind accepted'; fi
if run "$TMP/rewind" not-a-commit; then fail 'invalid target accepted'; fi
echo 'PASS merge ancestry, protected tree including package docs, MIT refresh, no-op, source conflict, invalid target and rewind'
