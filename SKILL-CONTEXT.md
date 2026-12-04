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
work, open a PR from a short-lived branch based on current `origin/dev` into
`dev`. Give the owner the PR URL in the delivery report. Run `npm run validate` on
the final revision and any additional checks called for by the change. Complete
the required independent review before merging.

Before merge, check the target branch's protection rules and which enabled CI
workflows or external checks apply to the current PR head or merge commit. An
empty PR check list alone is inconclusive. Wait for applicable pending checks.
If an expected check is missing, investigate its trigger and run it when
authorized. Resolve failed or unverifiable required checks before merging.
When no CI checks apply, squash-merge immediately after the local checks, review,
and provider requirements pass. When CI applies, squash-merge once those checks
also pass. Verify the resulting revision on remote `dev`.

Prepare releases from a verified `dev` revision through a release PR into
`main`. Follow [CONTRIBUTING.md](CONTRIBUTING.md#branches-and-pull-requests)
for the release merge commit and verification. Each update to `main` and each
release requires explicit owner authorization.
<!-- locus:locus-ship:end -->
