#!/usr/bin/env bash
set -euo pipefail

branch="automation/release-$RELEASE_VERSION"
title="chore(release): $RELEASE_VERSION"
printf '{\n  "version": "%s"\n}\n' "$RELEASE_VERSION" > release-version.json

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git switch -c "$branch"
git add -- ':(glob)**/package.json' pnpm-lock.yaml release-version.json
if git diff --cached --quiet; then
  echo "::error::No release version changes were produced."
  exit 1
fi
git commit -m "$title"
gh auth setup-git
git push --force-with-lease="refs/heads/$branch:" origin "$branch"
gh pr create --repo "$GITHUB_REPOSITORY" --base master --head "$branch" \
  --title "$title" \
  --body "Prepared release version \`$RELEASE_VERSION\`. Merge this PR before publishing."
