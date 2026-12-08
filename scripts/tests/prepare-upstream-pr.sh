#!/usr/bin/env bash
set -euo pipefail

SCRIPT=$(cd "$(dirname "$0")/.." && pwd)/prepare-upstream-pr.sh
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }
setup() {
  local n=$1
  mkdir -p "$TMP/$n/upstream" "$TMP/$n/local"
  git -C "$TMP/$n/upstream" init -q -b main
  git -C "$TMP/$n/local" init -q -b master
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
  printf 'local base\n' > local.txt
  git add .
  git commit -qm repository-base
  cd "$TMP/$n/upstream"
  mkdir .github
  printf 'upstream base\n' > README.md
  printf 'upstream license\n' > LICENSE
  printf 'upstream workflow\n' > .github/workflow.yml
  printf 'base\n' > source.txt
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
  git add .
  git commit -qm repository-customizations
  git remote add origin "$TMP/$n/origin.git"
  git init -q --bare "$TMP/$n/origin.git"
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
TARGET=$(upstream_commit "$TMP/clean" "printf 'changed\\n' > source.txt; printf 'fresh MIT\\n' > LICENSE; printf 'new\\n' > new.txt; rm .github/workflow.yml; printf 'new workflow\\n' > .github/added.yml")
OUT=$(run "$TMP/clean" "$TARGET")
[[ "$OUT" == *'prepared=true'* ]] || fail 'clean sync output'
[[ $(git -C "$TMP/clean/local" show HEAD^:README.md) == 'owned README' ]] || fail 'local ancestry'
[[ $(git -C "$TMP/clean/local" show HEAD:README.md) == 'owned README' ]] || fail 'protected README'
[[ $(git -C "$TMP/clean/local" show HEAD:LICENSE) == 'owned license' ]] || fail 'protected LICENSE'
[[ $(git -C "$TMP/clean/local" show HEAD:.github/workflow.yml) == 'owned workflow' ]] || fail 'protected workflow'
[[ ! -e "$TMP/clean/local/.github/added.yml" ]] || fail 'protected added file'
[[ $(git -C "$TMP/clean/local" show HEAD:UPSTREAM-LICENSE) == 'fresh MIT' ]] || fail 'upstream MIT'
[[ $(git -C "$TMP/clean/local" show HEAD:source.txt) == changed ]] || fail 'upstream source'

BEFORE_NOOP=$(git -C "$TMP/clean/local" rev-parse HEAD)
OUT=$(run "$TMP/clean" "$TARGET")
[[ "$OUT" == *'prepared=false'* ]] || fail 'no-op'
[[ $(git -C "$TMP/clean/local" rev-parse HEAD) == "$BEFORE_NOOP" ]] || fail 'no-op changed HEAD'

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
echo 'PASS merge ancestry, protected tree, MIT refresh, no-op, source conflict, invalid target and rewind'
