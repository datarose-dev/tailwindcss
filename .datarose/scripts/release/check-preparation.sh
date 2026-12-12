#!/usr/bin/env bash
set -euo pipefail

open=$(gh api --paginate "repos/$GITHUB_REPOSITORY/pulls?state=open&base=master&per_page=100" \
  --jq '.[] | .head.ref | select(startswith("automation/release-"))')
if [[ -n "$open" ]]; then
  echo "::error::A release preparation PR is already open. Merge or close it before preparing another release."
  exit 1
fi

branch="automation/release-$RELEASE_VERSION"
existing=$(git ls-remote --heads origin "refs/heads/$branch")
if [[ -n "$existing" ]]; then
  echo "::error::Branch $branch already exists; refusing to overwrite it."
  exit 1
fi
