#!/usr/bin/env bash
set -euo pipefail

TARGET=${1:?usage: prepare-upstream-pr.sh <upstream-commit>}
UPSTREAM_REF=refs/remotes/upstream/main
MIRROR_BRANCH=upstream
PR_BRANCH=automation/upstream-sync
PROTECTED=(README.md LICENSE .github)
UPSTREAM_LICENSE=UPSTREAM-LICENSE

cd "$(git rev-parse --show-toplevel)"
BASE=$(git rev-parse --verify HEAD^{commit})
# Package and crate README/LICENSE files are fork-owned. Restoring them from the
# pre-merge commit keeps upstream documentation changes from conflicting the sync.
while IFS= read -r path; do
  PROTECTED+=("$path")
done < <(git ls-tree -r --name-only "$BASE" -- packages crates | grep -E '(^|/)(README\.md|LICENSE)$' || true)
if [ -n "$(git status --porcelain)" ]; then
  echo "error: working tree must be clean" >&2
  exit 1
fi

git fetch --no-tags https://github.com/tailwindlabs/tailwindcss.git \
  main:refs/remotes/upstream/main
if [[ "$TARGET" =~ ^[0-9a-fA-F]{40}$ ]]; then
  TARGET_SHA=$(git rev-parse --verify "$TARGET^{commit}") || {
    echo "error: target commit unavailable locally: $TARGET" >&2
    exit 1
  }
else
  TARGET_SHA=$(git rev-parse --verify "$UPSTREAM_REF^{commit}")
  if [ "$TARGET" != "main" ]; then
    echo "error: target must be a full commit SHA or main" >&2
    exit 1
  fi
fi
if [ -z "$TARGET_SHA" ]; then
  echo "error: target is not a commit: $TARGET" >&2
  exit 1
fi
git merge-base --is-ancestor "$TARGET_SHA" "$UPSTREAM_REF" || {
  echo "error: target is not on fetched upstream/main history" >&2
  exit 1
}

if git show-ref --verify --quiet "refs/heads/$MIRROR_BRANCH"; then
  MIRROR_OLD=$(git rev-parse "refs/heads/$MIRROR_BRANCH")
  git merge-base --is-ancestor "$MIRROR_OLD" "$TARGET_SHA" || {
    echo "error: refusing to rewind upstream mirror branch" >&2
    exit 1
  }
fi
if git show-ref --verify --quiet refs/remotes/origin/upstream; then
  git merge-base --is-ancestor refs/remotes/origin/upstream "$TARGET_SHA" || {
    echo "error: refusing to rewind origin/upstream mirror" >&2
    exit 1
  }
fi
git branch -f "$MIRROR_BRANCH" "$TARGET_SHA"

if git merge-base --is-ancestor "$TARGET_SHA" "$BASE"; then
  echo "already up to date at $TARGET_SHA"
  echo "prepared=false"
  exit 0
fi

git switch -c "$PR_BRANCH" "$BASE"

set +e
git merge --no-commit --no-ff "$TARGET_SHA"
MERGE_STATUS=$?
set -e
for path in "${PROTECTED[@]}"; do
  git rm -r -q --cached --ignore-unmatch -- "$path"
  rm -rf -- "$path"
  if git cat-file -e "$BASE:$path" 2>/dev/null; then
    git checkout "$BASE" -- "$path"
  fi
done
if [ -f .github/workflows/sync-upstream.yml ]; then
  if ! python3 - .github/workflows/sync-upstream.yml "$TARGET_SHA" <<'PY'
from pathlib import Path
import re
import sys

path = Path(sys.argv[1])
target = sys.argv[2]
text = path.read_text()
lines = text.splitlines(keepends=True)
matches = []
in_dispatch_target = False
in_inputs = False
in_target = False
for index, line in enumerate(lines):
    stripped = line.strip()
    indent = len(line) - len(line.lstrip())
    if stripped == "workflow_dispatch:":
        in_dispatch_target = True
        in_inputs = in_target = False
    elif in_dispatch_target and indent <= 2 and stripped and not stripped.startswith("#"):
        in_dispatch_target = False
    if in_dispatch_target:
        if indent == 4 and stripped == "inputs:":
            in_inputs, in_target = True, False
        elif in_inputs and indent == 6 and stripped.startswith("target:"):
            in_target = True
        elif in_target and indent == 8 and stripped.startswith("default:"):
            matches.append(index)
        elif in_target and indent <= 6 and stripped and not stripped.startswith("#"):
            in_target = False

if not matches:
    raise SystemExit("error: sync-upstream workflow target.default is missing")
if len(matches) != 1:
    raise SystemExit("error: sync-upstream workflow target.default is ambiguous")
index = matches[0]
line = lines[index]
prefix, value = line.split("default:", 1)
ending = "\r\n" if line.endswith("\r\n") else "\n" if line.endswith("\n") else ""
content = line[:-len(ending)] if ending else line
value = content.split("default:", 1)[1]
comment = re.search(r"\s+#.*$", value)
suffix = comment.group(0) if comment else ""
current = value[:comment.start()] if comment else value
if current.strip().strip("\"'") != target:
    lines[index] = f"{prefix}default: {target}{suffix}{ending}"
    path.write_text("".join(lines))
PY
  then
    git merge --abort
    git switch -
    exit 2
  fi
  git add -- .github/workflows/sync-upstream.yml
fi
if [ "$MERGE_STATUS" -ne 0 ]; then
  CONFLICTS=$(git diff --name-only --diff-filter=U || true)
  if [ -n "$CONFLICTS" ]; then
    printf 'error: upstream merge conflicts; no branch push or PR created\n%s\n' "$CONFLICTS" >&2
    git merge --abort
    git switch -
    exit 2
  fi
fi
if git cat-file -e "$TARGET_SHA:LICENSE" 2>/dev/null; then
  git show "$TARGET_SHA:LICENSE" > "$UPSTREAM_LICENSE"
  git add -- "$UPSTREAM_LICENSE"
else
  echo "error: target commit has no LICENSE; refusing stale upstream notice" >&2
  git merge --abort
  git switch -
  exit 2
fi

git commit -m "Sync upstream $TARGET_SHA"
echo "prepared $PR_BRANCH at $(git rev-parse HEAD), based on $BASE"
echo "prepared=true"
