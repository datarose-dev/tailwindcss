# Inbound upstream sync

The manually dispatched **Sync upstream** workflow prepares an inbound merge
from `tailwindlabs/tailwindcss` into `master`. It does not merge the pull
request automatically.

The workflow initially defaults to the frozen
`c2bfe3538e4b69762358c48b502a5449cf016872` baseline. Enter a different commit
explicitly to sync a newer upstream point. The generated PR updates only
`workflow_dispatch.inputs.target.default` to that resolved full commit SHA.
After review and merge, the workflow's next default is therefore the newest
accepted target. There is no scheduled job, so withheld commits are not
included automatically. The chosen commit must be in fetched `upstream/main`
history.

The workflow fetches upstream `main` into `upstream/main` and advances the
`upstream` mirror branch only by fast-forward, then creates
`automation/upstream-sync` from current `master` and makes a normal
merge commit. It restores `README.md`, `LICENSE`, `.github/`, `.datarose/`, and every `README.md` and
`LICENSE` under `packages/` and `crates/` from the pre-merge `master` commit.
Upstream changes to those files are intentionally ignored; edit them in the fork.
The one exception is that it updates only
`.github/workflows/sync-upstream.yml`'s `workflow_dispatch.inputs.target.default`
to the resolved target SHA. The upstream MIT notice is stored in
`UPSTREAM-LICENSE`. It does not run scripts from fetched upstream content.
Conflicts stop the run and report affected paths; resolve them separately
before dispatching again.

An existing open sync PR causes the workflow to skip without updating or
overwriting its branch. When target is already an ancestor of `master`, the
workflow reports a no-op and does not push a branch or create a PR. The
workflow never force-pushes `master` or `upstream`.

Enable **Allow GitHub Actions to create and approve pull requests** in the
repository Actions settings. The workflow uses `GITHUB_TOKEN` with contents
and pull-request write permissions. After review, merge the PR with a merge
commit; do not squash it, because preserving upstream history is required.

Run local fixture tests with:

```sh
bash -n .datarose/scripts/upstream/prepare-upstream-pr.sh .datarose/tests/prepare-upstream-pr.sh
bash .datarose/tests/prepare-upstream-pr.sh
```
