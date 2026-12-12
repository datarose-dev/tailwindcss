# Datarose automation

Keep `scripts/` identical to the last integrated Tailwind Labs commit. CI compares
its Git tree with the merge base of `HEAD` and `origin/upstream`. A full checkout
with the mirror branch is required. Never copy fork changes into that mirror.

Run from the repository root:

```sh
bash .datarose/scripts/upstream/check-scripts.sh
bash .datarose/tests/check-upstream-sync.sh
bash .datarose/tests/prepare-upstream-pr.sh
node --test .datarose/tests/*.checks.mjs
```

- `scripts/upstream/` tracks stable releases, prepares sync PRs and validates the
  merge. Both sync paths keep this directory and the fork workflows intact.
- `scripts/release/` selects the version, rewrites package names, updates manifests,
  packs workspaces and publishes archives. Run mutating commands only in a disposable
  checkout. The root workspace is not an npm release package.
- `tests/` exercises these paths without publishing packages or GitHub releases.

See [upstream sync](../docs/upstream-sync.md) and [release operations](../docs/release.md).
