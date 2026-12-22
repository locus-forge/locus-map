# Audit or revise an existing map

The coordinator works outside Pi duties. Identify the requested map, its source and any handoff.
Follow the [checkout rules](folder.md#source-checkout) for code. The current request takes precedence.

- **Code audit.** Apply the [source checks](../04-author/grounding.md) within scope. For audit only,
  report findings, sources and gaps in the reply. Stop without writing files, migrating feedback or building.
- **Git refresh.** Compare the requested revisions, defaulting to the last checked code revision in the handoff
  and the current commit. A layout edit does not reset the baseline. If unknown, check current sources and state the limit.
  Inspect `git diff BASE TARGET` from the repository root when both revisions are known. Include new and removed files
  beyond existing citations. For requested local changes, include staged, unstaged and new files in scope.
  Trace shared settings to each consumer and its overrides. Check removed contracts for remaining callers. Update affected facts and scenarios.
  Preserve unaffected IDs, wording and order. Report older omissions separately. If no update is needed, explain why and stop.
- **Feedback.** For `<name>.locus-map.json`, read the sibling `<name>.feedback.md`. If only the source exists, use the
  intended document name. A task-only `map.mjs` uses `map.feedback.md` beside it and the [task-map build](../04-author/task-maps.md).
  [Check older diagrams](revise.md#older-diagrams) before changing feedback. Keep resolved remarks as history.
  For each in-scope remark, continue or create one entry with the user's words, observed version and affected element
  when known. Code changes alone need no feedback file.

For edits, read project preferences and relevant feedback. Keep the topic, map ID and unaffected titles and links.
For [architecture revisions](../04-author/connected-diagram.md#technical-architecture-maps), check the affected titles, boundaries and calls.
Before revising a custom `draw-scene-v1` workflow, follow the
[composition and Draw reading steps](../02-choice/visual-composition.md#sequential-chains-and-decision-branches).
Recheck the flow before carrying over an old single-screen grid.
Test copies under `archive/` and put only requested alternatives in `drafts/`.
Resume at the first affected step of the [authoring route](../../SKILL.md). A new goal returns to 1, a changed form to 2 and a factual change to 3.
[Review changed structure](../04-author/diagram-plan.md) at 4 for a source draft. A layout-only correction stays in the build loop at 5.
For a [series](series.md#continue-after-a-page), check other pages only where they depend on the change.
For changed meaning, [check the affected claims](../04-author/grounding.md). For research, return to the responsible
phase for fresh independent review before building a [new revision](../authoring-order.md). Preserve the edited original.
Edit the author source, rebuild and inspect the candidate at reading size. Follow [draft replacement rules](folder.md#updates).
When updating element descriptions, follow [inspector descriptions](../04-author/inspector-descriptions.md): edit bound files in `<topic>/materials/` in place, update `<topic>/materials/README.md`, and clean up map-owned orphans explicitly.

Report the revision, checks, gaps and any affected scenarios or callers. Update the feedback entry when applicable
with the candidate revision, result and any user response. A reader's answer cannot establish user acceptance.
For a disputed reading, give an authorized independent reader only the public map and question.

### Older diagrams

On a revision, check an older handoff's explicit Feedback section for entries attributable to the selected
map. Match its named source or delivered document and the referenced revision. In a shared directory,
leave remarks with unclear ownership in place.

- **No sidecar or prior transfer for this map.** Move its identified entries with their wording and outcomes.
  Verify them in the new sibling file before replacing just the transferred text with a pointer naming that file.
  Preserve the original request, source facts, build pointers and other maps' notes.
- **A sidecar exists or the handoff already points to it.** The user may have edited or deleted entries there.
  Remove only verified duplicates for this map from the legacy section, leaving the pointer. Leave unmatched
  or conflicting old text in place and ask which to keep if it matters to this revision. Never silently reimport it
  or recreate a removed sidecar from an old transfer.

### Keep, forget or share a choice

- A correction or approval applies to this map. Structured Inspector description rules (`allow_note`, `markdown`, `markdown_dir`) belong in `~/.locus-map/settings.toml` or `<library>/settings.toml` (read via `locus-map settings --json`), not in `preferences.md`. When the user asks to reuse a drawing choice, record its scope
  and action as one bullet in the target project's optional `.locus-map/preferences.md`. Update a matching bullet
  in place. For example, “move this retry branch below the decision” becomes “On incident maps, place retry
  branches below their decisions” only when the user wants that default.
- The user may edit or remove either kind of note directly or ask in chat. Change only the requested entry.
  Reread preferences for each map; earlier feedback cannot restore a forgotten default.
- When a recurring issue could help other projects, offer a separate product task with a neutral reproducer and
  a reader-visible check. The skill owns the authoring procedure, Draw owns drawing primitives, and Map owns its
  viewer. Take the proposal into the shared repository when requested, through normal review.
