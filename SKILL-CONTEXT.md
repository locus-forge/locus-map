# Locus Map skill context

## Viewer design

<!-- locus:locus-plan:begin -->
When planning viewer or Inspector changes, read [accepted viewer design decisions](docs/decisions.md) and use the relevant decision's reader interaction as an acceptance example. Follow the ledger's recording procedure when the owner changes an accepted interaction.
<!-- locus:locus-plan:end -->

<!-- locus:locus-dev:begin -->
When changing viewer interactions, open the applicable record in [accepted viewer design decisions](docs/decisions.md) and verify the reader action it describes. For card selection, check [Inspector reading order](docs/VIEWER.md#inspector-reading-order).
<!-- locus:locus-dev:end -->

## Shipping

<!-- locus:locus-ship:begin -->
Write pull requests, reviews, comments, and replies in English.

For every completed repository change, including feature, fix, and documentation
work, execute the full delivery pipeline end-to-end without waiting to be asked
again:

1. Commit staged changes on a short-lived branch based on current `origin/dev`,
   run `npm run validate` on the final revision (plus browser tests when viewer
   UI changes), push, and open a PR into `dev`.
2. Complete the required independent review and wait for all applicable CI
   workflows or external checks on the PR head (an empty check list alone is
   inconclusive; investigate missing expected checks). Resolve any failures,
   then squash-merge into `dev` and verify remote `origin/dev`.
3. For user-facing product changes (viewer, CLI, authoring, skills, contracts),
   immediately promote the verified `dev` revision through a release PR into
   `main` (merge commit after CI passes), publish the release (`vX.Y.Z` / npm
   `@latest`), and merge the automated back-merge PR (`chore/sync-dev-vX.Y.Z`)
   into `dev`, following [CONTRIBUTING.md](CONTRIBUTING.md#branches-and-pull-requests)
   and local operator rules in `AGENTS.local.md` when present.
4. Keep the local installed `locus-map` on the owner's machine up to date so
   new fixes are immediately usable (install the built local package first when
   immediate testing is helpful, then install the published npm version once
   release publication completes).

Give the owner the PR URL, released version, and local install verification in
the delivery report.
<!-- locus:locus-ship:end -->
