# Revise a diagram from feedback

The coordinator follows this workflow for an existing map, whether the remark arrives in chat, by dictation,
or as a note edited directly by the user. The project can contain several maps.

Keep the existing topic, map ID, title and links for corrections. Test a copy under
`archive/` when needed. Expose a second page in `drafts/` only for requested alternatives.

1. **Read before editing.** Find the delivered `<name>.locus-map.json` and read its sibling
   `<name>.feedback.md` if present. For example, `orders.v2.locus-map.json` pairs with `orders.v2.feedback.md`.
   If only an authored source exists, use the intended delivered name in its diagram folder. A task-only
   `map.mjs` uses `map.feedback.md` beside the module and the [task-map build](../04-author/task-maps.md). Consult the current
   project's drawing preferences and the diagram's handoff, when present, for the source and revision shown.
   Before creating or changing the file, [check older diagrams](revise.md#older-diagrams) for legacy feedback.
   The user's current request takes precedence. Use outstanding remarks in scope; keep resolved items as history.
2. **Record the remark.** Create the sibling file on the first actual correction. Keep one entry per remark with
   the user's own words, the version they saw and the affected element when known. If the user wrote the note in
   the file, continue that entry. A new map with no feedback needs no file or task.
3. **Correct and check.** Edit the authored source, rebuild a candidate and inspect the affected part at reading
   size. If the remark changes a fact, label meaning or relationship, verify it against the sources; on the research
   route return to the responsible phase before building. A layout change can stay in the build loop. For a source draft, follow
   [the replacement rules](folder.md#updates). For a research map, build a new research revision and keep
   the previous edited document available through the [research authoring order](../authoring-order.md).
4. **Report the result.** Update the same entry with the candidate revision, what changed and what was actually
   checked. Record the user's reaction when given. A rendered candidate, an independent reader's answer and the
   user's acceptance are different observations. For a disputed reading, an authorized independent reader gets
   the public map and a question; keep the feedback and expected answer with the coordinator.

A note can be a few lines of Markdown:

> **Build 1 · retry arrow.** “I lose the retry path when I open this card.”
> Build 2 moves the retry branch below the decision. Checked the branch with the Inspector open.
> Awaiting the user's reaction.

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

- A correction or approval applies to this map. When the user asks to reuse a drawing choice, record its scope
  and action as one bullet in the target project's optional `.locus-map/preferences.md`. Update a matching bullet
  in place. For example, “move this retry branch below the decision” becomes “On incident maps, place retry
  branches below their decisions” only when the user wants that default.
- The user may edit or remove either kind of note directly or ask in chat. Change only the requested entry.
  Reread preferences for each map; earlier feedback cannot restore a forgotten default.
- When a recurring issue could help other projects, offer a separate product task with a neutral reproducer and
  a reader-visible check. The skill owns the authoring procedure, Draw owns drawing primitives, and Map owns its
  viewer. Take the proposal into the shared repository when requested, through normal review.
