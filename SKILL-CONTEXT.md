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
   when local installation is authorized, build and install a local preview
   package from the verified `dev` revision (with a distinguishable preview
   version) and reopen the local workspace **before** publishing to npm so the
   running server and live header reflect the new build immediately. Follow the
   local operator procedure and installation authority. When the owner needs to
   inspect a change or request follow-up fixes on `dev`, iterate on the local
   preview before cutting a release.
4. For those verified user-facing `dev` revisions, promote the change through a
   release PR into `main` (merge commit after CI passes), publish the release
   (`vX.Y.Z` / npm `@latest`), and merge the automated back-merge PR
   (`chore/sync-dev-vX.Y.Z`) into `dev`, following
   [CONTRIBUTING.md](CONTRIBUTING.md#branches-and-pull-requests) and local
   operator rules in `AGENTS.local.md` when present.
5. After every stable release, including patches without viewer changes, when
   local installation is authorized, install or upgrade the local installation
   to the published version and reopen the local workspace so the server and
   live page report the released version.

The server loads its interface at startup. After each installation, check the
active executable and package, preserve the selected project and page by name,
and protect unsaved edits. Restart only the verified Locus Map workspace on
its configured port (default `8181`). Start it there if stopped. Never displace
an unrelated listener or silently switch ports.

Use the new private launch to reopen the page in the built-in browser with
the access needed for the requested action. Keep launch credentials private.
Check that the server and the open page both report the installed version.
Verify the changed behavior on the live page and leave it open for the owner.

A build, screenshot or preview alone cannot confirm local delivery. Report
any remaining blocker to installation, restart or live verification separately
from Git and release status.

Give the owner the PR URL, released version, and local install verification in
the delivery report.
<!-- locus:locus-ship:end -->
