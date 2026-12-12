# Locus Map skill context

## Viewer design

<!-- locus:locus-plan:begin -->
When planning viewer or Inspector changes, read [accepted viewer design decisions](docs/decisions.md) and use the relevant decision's reader interaction as an acceptance example. Follow the ledger's recording procedure when the owner changes an accepted interaction.
<!-- locus:locus-plan:end -->

<!-- locus:locus-dev:begin -->
Keep Contents a simple page tree. Cross-map links belong on the canvas and in
the selected card. Keep extra titles and questions out of the space above
the canvas. Put the Inspector outline before Back.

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
4. For viewer changes, deliver a working local installation. When the owner
   needs to try the change before release, install the tested local package
   before asking for visual approval. After release, update to the published
   version. Follow the local operator procedure and installation authority.

After installation, verify which executable and package are active. Preserve
the selected project and page, protect unsaved work, and restart the verified
Locus Map viewer on the same configured port (default `8181`). Reopen the
private workspace in the built-in browser with the access needed for the
requested action. Confirm the running version and the changed behavior on the
actual page. Leave it open for the owner. Keep launch credentials private.

A build, screenshot or preview alone cannot confirm local delivery. Report
any remaining blocker to installation, restart or live verification separately
from Git and release status.

Give the owner the PR URL, released version, and local install verification in
the delivery report.
<!-- locus:locus-ship:end -->
