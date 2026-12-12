#!/usr/bin/env bash
set -euo pipefail

# Compare against the last integrated upstream commit, not a newer mirror tip.
base=$(git merge-base HEAD origin/upstream)
git diff --exit-code "$base" HEAD -- scripts/
