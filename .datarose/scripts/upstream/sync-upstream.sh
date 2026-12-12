#!/usr/bin/env bash
#
# Merge a newer tailwindlabs/tailwindcss revision into master while keeping
# this repository's own README.md, LICENSE and .github/ untouched.
#
# Usage: .datarose/scripts/upstream/sync-upstream.sh [target]
#
#   target  Upstream revision to sync to. Accepts anything git resolves:
#           a branch (default: upstream/main), a tag, a commit sha, or an
#           expression such as main~4.
#
# The script never rebases and never force-pushes. Every run leaves a
# pre-sync-<timestamp> tag behind so a bad merge can be undone with
# `git reset --hard pre-sync-<timestamp>`.
set -euo pipefail

PROTECTED=(README.md LICENSE .datarose .github)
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

git merge-base --is-ancestor "$TARGET_SHA" upstream/main || {
  echo "error: target is not part of upstream/main" >&2
  exit 1
}
if git show-ref --verify --quiet refs/heads/upstream &&
  ! git merge-base --is-ancestor refs/heads/upstream "$TARGET_SHA"; then
  echo "error: refusing to rewind upstream mirror branch" >&2
  exit 1
fi

BACKUP_TAG="pre-sync-$(date -u +%Y%m%dT%H%M%SZ)"
# A lightweight tag on purpose: `git tag` would honour tag.gpgSign and block on
# an editor or a passphrase prompt.
git update-ref "refs/tags/$BACKUP_TAG" "$(git rev-parse HEAD)" ""
echo "backup tag: $BACKUP_TAG"
git branch -f upstream "$TARGET_SHA"

if git merge-base --is-ancestor "$TARGET_SHA" HEAD; then
  echo "already up to date at $SHORT"
  exit 0
fi

if ! git merge --allow-unrelated-histories --no-commit --no-ff upstream; then
  git rev-parse --verify --quiet MERGE_HEAD >/dev/null || exit 1
fi

# Restore our protected files from the pre-merge commit; `master` still points
# at it, because the merge commit is created only below.
# Drop any upstream .github/ tree; this repository keeps its own (or none).
for path in "${PROTECTED[@]}"; do
  if git cat-file -e "HEAD:$path" 2>/dev/null || git ls-files --error-unmatch -- "$path" >/dev/null 2>&1; then
    git restore --source=HEAD --staged --worktree -- "$path"
  fi
done

# Keep upstream's MIT notice next to our own license.
if git cat-file -e "upstream:LICENSE" 2>/dev/null; then
  git show "upstream:LICENSE" > "$UPSTREAM_LICENSE"
  git add "$UPSTREAM_LICENSE"
fi

UNRESOLVED=$(git diff --name-only --diff-filter=U)
if [ -n "$UNRESOLVED" ]; then
  echo "upstream changed files that we also changed; resolve them by hand:" >&2
  echo "$UNRESOLVED" >&2
  echo "then finish with: git commit --no-edit -m 'Sync upstream $SHORT'" >&2
  exit 2
fi
git commit --no-edit -m "Sync upstream $SHORT"

echo "master now includes upstream $SHORT"
