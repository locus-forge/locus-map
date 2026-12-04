# Local cited-source freshness checker

`src/freshness/index.js` provides a dependency-free, Node-only identity check.
It compares **only the cited whole-file identities** at an explicit target. It
does not infer architecture, judge semantic truth, update the model, search for
renamed files, contact URLs, fetch Git objects, call a model, or start a watcher.
The model's `current | proposed | unknown` claims remain untouched.

## API and explicit local bindings

```js
import { checkFreshness } from './src/freshness/index.js';

const report = await checkFreshness(modelOrJsonText, {
  repositories: {
    'https://example.com/team/repository': {
      root: '/absolute/path/to/local/worktree',
      targetRevision: '0123456789012345678901234567890123456789',
    },
  },
  documents: {
    'docs/design.md': {
      root: '/absolute/path/to/local/snapshots',
      path: 'current/design.md',
    },
  },
});
```

The example revision is illustrative. Supply a real, locally available, full
lowercase 40- or 64-hex **commit** ID. Branches, tags, short IDs, tree/blob IDs,
revision expressions and implicit `HEAD` targets are not accepted.

Repository keys must exactly match the credential-free HTTPS source identity.
The mapping is an explicit **caller-trusted assertion** that this local root
represents that repository. The checker does not guess, normalize or validate
that association using `origin`, and it cannot prove where a clone came from.
The supplied root must resolve to the worktree's actual root, not a subdirectory.
Bare repositories are unsupported because cited working-tree changes must be
excluded. Roots may themselves be caller-selected aliases; symlinks below the
resolved root are excluded.

Document keys must exactly match the source's portable document path. `path`
selects the caller-supplied **current snapshot** beneath its absolute `root`.
The whole snapshot is hashed with ordinary SHA-256 and compared with the pinned
document hash. This is not an HTTP reachability check or an assertion about the
document's publisher. No source URL is opened. Document snapshots have no
repository revision.

Options accept only these fields and plain JSON data. Unknown fields, unsafe
portable paths, relative roots, credentials in repository URLs and malformed
revisions reject with `FreshnessOptionsError` / `INVALID_FRESHNESS_OPTIONS`.
The model is parsed and checked with the shared contract before any local I/O;
invalid models throw the existing `ModelValidationError`. Missing mappings are
ordinary per-evidence `unavailable` results. With no evidence, the result is an
empty successful observation, not proof of the model's correctness.

## Report and result semantics

The returned JSON object contains:

- `schemaVersion: 1`, `modelId`
- `evidence`: one result per catalog entry, in catalog order, including unreferenced entries
- `summary`: counts of `unchanged`, `changed`, `unavailable` and `unknown`
- `impactedNodeIds`, `impactedEdgeIds`: directly citing elements with any result
  other than `unchanged`, deduplicated and in model order; no inferred propagation
- `errors`: `{ evidenceId, code, message }` for excluded or unavailable observations

Each evidence result includes `evidenceId`, original evidence `state`, `status`,
`reasonCode`, `reason`, `nodeIds` and `edgeIds`. Available evidence also includes
the pinned `source`. Repository evidence always includes `targetRevision`:
the explicit requested commit, or `null` when no matching binding was supplied.
Its presence does not assert a successful read. A successful file comparison
adds `checkedContentHash`. Local roots, raw Git stderr and remote configuration
are never included in the report.

Repository comparisons first verify the actual file blob at the pinned base
commit against `source.contentHash`, then compare the same path at the explicit
target commit:

| Result | Meaning |
| --- | --- |
| `unchanged` | Same whole-file blob identity; a newer commit alone does not make evidence stale |
| `changed` | Different blob identity, or cited path removed/renamed away at the target |
| `unavailable` | No exact local binding, inaccessible root, unavailable base/target commit or unavailable base path |
| `unknown` | Explicitly missing evidence, declared base hash mismatch, dirty cited working-tree path or unsupported/symlink source |

A deleted/renamed-away target returns `changed`, `targetMissing: true` and
`SOURCE_PATH_REMOVED`, without inventing a content hash. The report is deliberately
separate from the model's `freshness` record: deletion does not fit a record that
requires a successful target hash. Do not insert report objects into the model
or silently repin sources. A human/authorized workflow decides any semantic edit.

When reached, `workingTree.status` is `clean` or `excluded`. The checker reads
only cited worktree files and their index entries, comparing them with the
checkout's HEAD. Dirty/staged/conflicted cited files, dirty executable mode,
untracked content at cited paths and symlinks are excluded, including changes
hidden by Git's `assume-unchanged` flag. Unrelated dirty paths do not invalidate
the result. A clean checkout may be at a different commit from the requested
target; `HEAD` is used only to inspect local edits.

No Git filters are executed. Consequently, a checkout whose clean/smudge filters
or line-ending conversion make working bytes differ from the Git blob is
conservatively `unknown`. A missing sparse-checkout file is also excluded. A
committed executable-mode-only change with identical bytes remains `unchanged`.
Unsupported file objects fail closed. Line ranges are structurally validated by
the contract but are not reinterpreted or proven meaningful by this checker.

## CLI

Diagram authoring has a separate range observation:
`buildDiagram({ citationBindings, ... })` / `build-map.mjs --source ...
--citation-bindings FILE` reports `citationChecks`, including explicit `unbound`
for omitted bindings. It reuses `readSourceObservation` over the named commit or
accepted document snapshot, consumes every bounded excerpt, and leaves meaning
unverified even for valid ranges. Whole-file citations assert no line numbers.
The research `buildMap` / `--author --research --source-bindings` route retains
its own bindings, dirty-HEAD and snapshot refusals, and checks cited ranges before
returning available evidence. These authoring checks do not change the freshness
checker above, whose observations remain whole-file identity comparisons.
See [the citation binding contract](DIAGRAM-SOURCE.md#optional-local-citation-range-checks).

```sh
node src/freshness/cli.mjs model.json freshness-options.json
node --test tests/freshness/*.test.mjs
```

The CLI actually runs the check, writing exactly one JSON result to stdout and
never rewriting either input. Exit codes:

- `0`: every supplied evidence entry is unchanged, or catalog is empty
- `1`: check completed with changed, unavailable and/or unknown evidence
- `2`: malformed model/options, unreadable input or invalid invocation

CLI error output is sanitized and contains a stable error code. API runtime
read failures are collected per evidence rather than aborting unrelated sources.

## Cost and safety boundaries

Git calls use argument arrays without a shell. Tree/index reads batch only cited
portable paths with a 24 KB argument budget. Commit/tree lookups are reused per
repository/revision, and duplicate cited paths are hashed once per repository.
Local document snapshots are cached per explicit binding. The checker reads
cited file bytes once to detect local edits, not the entire repository tree or
history; there is no AST pass, model call, network request or persistent cache.

Each Git command has a 15-second timeout and an 8 MiB output limit. Inherited Git
environment overrides, global/system Git config, replacement objects, optional
locks and lazy fetching are disabled. Partial-clone/promisor configurations are
rejected before object lookup, also protecting Git versions that do not honor
the no-lazy-fetch environment variable. No status/diff command, clean/smudge
filter, hook, fsmonitor or remote command is invoked. The caller-selected local
repository and its metadata remain a trusted input; this is not a sandbox for a
hostile Git executable or actively adversarial filesystem.

Snapshot reads require regular files, reject symlink traversal, verify realpath
containment and opened inode identity before reading, and detect file changes
during hashing. Hashing streams bytes rather than loading a whole file into
memory. Observations are point-in-time checks, not an atomic multi-file snapshot
or a guarantee that files stay unchanged after the check.
