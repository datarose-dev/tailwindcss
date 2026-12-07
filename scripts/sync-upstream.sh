#!/usr/bin/env bash
#
# Merge a newer tailwindlabs/tailwindcss revision into master while keeping
# this repository's own README.md, LICENSE and .github/ untouched.
#
# Usage: scripts/sync-upstream.sh [target]
#
#   target  Upstream revision to sync to. Accepts anything git resolves:
#           a branch (default: upstream/main), a tag, a commit sha, or an
#           expression such as main~4.
#
# The script never rebases and never force-pushes. Every run leaves a
# pre-sync-<timestamp> tag behind so a bad merge can be undone with
# `git reset --hard pre-sync-<timestamp>`.
set -euo pipefail

PROTECTED=(README.md LICENSE)
UPSTREAM_LICENSE=UPSTREAM-LICENSE
TARGET=${1:-upstream/main}

cd "$(git rev-parse --show-toplevel)"

BRANCH=$(git rev-parse --abbrev-ref HEAD)
if [ "$BRANCH" != "master" ]; then
  echo "error: run this on master (currently on $BRANCH)" >&2
  exit 1
fi

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "error: commit or stash tracked changes before syncing" >&2
  exit 1
fi

git remote get-url upstream >/dev/null 2>&1 || {
  echo "error: no 'upstream' remote configured" >&2
  exit 1
}

git fetch --no-tags upstream main:refs/remotes/upstream/main

# Accept a bare expression such as `main~4` by resolving it against the
# remote-tracking branch too.
resolve() {
  git rev-parse --verify --quiet "$1^{commit}" ||
    git rev-parse --verify --quiet "upstream/$1^{commit}"
}

if ! TARGET_SHA=$(resolve "$TARGET"); then
  echo "error: cannot resolve '$TARGET'" >&2
  exit 1
fi
SHORT=$(git rev-parse --short "$TARGET_SHA")
echo "syncing to $SHORT ($TARGET)"

git branch -f upstream "$TARGET_SHA"

BACKUP_TAG="pre-sync-$(date -u +%Y%m%dT%H%M%SZ)"
# A lightweight tag on purpose: `git tag` would honour tag.gpgSign and block on
# an editor or a passphrase prompt.
git update-ref "refs/tags/$BACKUP_TAG" "$(git rev-parse HEAD)"
echo "backup tag: $BACKUP_TAG"

BEFORE=$(git rev-parse HEAD)

set +e
git merge --allow-unrelated-histories --no-edit upstream
set -e

# Restore our protected files from the pre-merge commit; `master` still points
# at it, because the merge commit is created only below.
for path in "${PROTECTED[@]}"; do
  if git cat-file -e "master:$path" 2>/dev/null; then
    git checkout master -- "$path"
  else
    git rm -q --cached --ignore-unmatch "$path" >/dev/null 2>&1 || true
    rm -f "$path"
  fi
done

# Drop any upstream .github/ tree; this repository keeps its own (or none).
if [ -d .github ] || git ls-files --cached .github | grep -q .; then
  git rm -r -q --cached --ignore-unmatch .github >/dev/null 2>&1 || true
  rm -rf .github
fi

# Keep upstream's MIT notice next to our own license.
if git cat-file -e "upstream:LICENSE" 2>/dev/null; then
  git show "upstream:LICENSE" > "$UPSTREAM_LICENSE"
  git add "$UPSTREAM_LICENSE"
fi

if [ -f .git/MERGE_HEAD ]; then
  UNRESOLVED=$(git diff --name-only --diff-filter=U)
  if [ -n "$UNRESOLVED" ]; then
    echo "upstream changed files that we also changed; resolve them by hand:" >&2
    echo "$UNRESOLVED" >&2
    echo "then finish with: git commit --no-edit -m 'Sync upstream $SHORT'" >&2
    exit 2
  fi
  git commit --no-edit -m "Sync upstream $SHORT"
elif ! git diff --cached --quiet; then
  git commit --amend --no-edit
elif [ "$(git rev-parse HEAD)" = "$BEFORE" ]; then
  echo "already up to date at $SHORT"
  exit 0
fi

echo "master now includes upstream $SHORT"
