# Inspector policy, materials, and source grounding

Settings merge `<library>/settings.toml` over `~/.locus-map/settings.toml` and defaults (`"$MAP_BIN" settings --json`; `LOCUS_MAP_USER_SETTINGS=0` / `LOCUS_MAP_USER_SETTINGS_FILE` control user lookup).
Keep `settings.toml` separate from `locus-map.toml` (navigation), `~/.locus-map/projects.toml` (workspace tabs), and `.locus-map/preferences.md` (drawing habits).

## 1. `settings.toml` Inspector policy (`version = 1`)

| Key | Values (default first) | Effect and non-blocking warnings on internal nodes |
| --- | --- | --- |
| `inspector.mode` | `"either"`, `"note"`, `"document"`, `"dedicated"` | `"either"`: inline `details` **or** `.md` in `materials[0]` (`INSPECTOR_MIXED_DESCRIPTION` if a node mixes `details` and `.md`). `"note"`: inline `details` only (`INSPECTOR_MARKDOWN_DISALLOWED` if `.md` is attached). `"document"`: requires `.md` in `materials[0]` (`INSPECTOR_MARKDOWN_MISSING`) and forbids `details` (`INSPECTOR_NOTE_DISALLOWED`). `"dedicated"`: like `"document"`, plus `materials[0]` must live under topic `markdown_dir` (`INSPECTOR_MARKDOWN_LOCATION`). |
| `inspector.markdown_dir` | `"materials"`, `"."`, or topic subfolder | Topic-relative folder for `.md` files outside `archive`, `artifacts`, `builds`, `source`, `helpers`, `drafts`, `__pycache__`, `node_modules`. |

Legacy `allow_note` and `markdown` keys remain readable as deprecated aliases when `mode` is omitted. Relations, external nodes, and task cards are exempt from `INSPECTOR_*` warnings. If all keys report `source: "defaults"` and descriptions were left open, ask one concise question only when it changes deliverables.

## 2. Single text owner per element, citations, and existing-doc relevance

Cover every semantic node and relation in interactive maps unless narrowed. Keep the decisive action, direction, and branch guard visible with Inspector closed, using the reader's requested language.

Explain what the selected card means in the current view. The link leads to another drawing. It cannot supply this explanation.
For a message, select both arrow and caption after reopening. Check the operation, direction, guard and outcome
against the caller and receiver. A correctly linked note about a failed write can still misdescribe a successful reply.
Check [the exchange against sources](notation-and-review.md#check-the-model-against-sources) before reusing a note.

- **Choose the original first.** When an existing Markdown file or section answers the question, open it directly. For a task, put its actual source-root-relative `task.md` in `materials[0]` as `{ sourcePath: taskPath }`. Listing it only in `sources` hides the statement behind **Sources**. Use the canvas label as the card name.
- **Write a focused note when needed.** For a brief answer without supporting Markdown, use `details` without repeating the title. If readers need supporting documents, put a card-specific `materials/<slug>.md` first and attach relevant documentation and ADRs after it. For example, the Orders card in `overview/overview.mjs` can use `materials/orders.md` to explain who owns retries, followed by the decision that sets the limit. Write a separate note in another view when it answers a different question.
- **One text owner per element.** Use inline `details` with `detailsFormat: "commonmark-v1"` and no attachments, or put Markdown in `materials[0]` and omit `details`. A short note can be a few lines without headings.
- **Supporting files.** After the primary Markdown, list relevant design notes, guides or HTML reports in `materials[1..n]`. The limit is 12 files per element and 128 per bundle.
- **Component ADRs and architectural coverage.** Keep Architecture Decision Records out of generic `materials` and line-level `sources` when they govern a component. Attach `coverage` (plain text or 1–12 scope items) and `adrs` (`id`, `title`, `status` of `proposed` / `accepted` / `superseded` / `deprecated`, optional `supersededBy`, `summary`, `covers`, and `.md` `sourcePath` with optional `#heading-id`) directly on the node, or declare shared `[[adrs]]` with `targets = [{ node, topic?, map?, covers? }]` once in `.locus-map/locus-map.toml`. Build embeds referenced ADR `.md` files into `model.reading.files` for offline **Read ADR** viewing in the Inspector's **Decisions · N** section without entering the material picker or triggering `INSPECTOR_*` policy warnings.
- **`sources`:** exact `path:line-range` citations (editor and **Copy path** actions with `source_root`). State missing evidence explicitly. Optional `--citation-bindings <FILE>` checks local line ranges (`claims` stay `"unverified"`).
- **Existing repo docs:** link `{ sourcePath: "docs/auth.md#token-refresh" }` **only** when it explains that element, lands on `#heading-id`, and adds substance beyond the card label. Reject generic `README.md` overviews (`ORIGINAL_MATERIAL_*` warns on missing targets); write a focused topic-local `.md` instead.

### Revisiting a concern after a map edit

Keep the risk register separate. Add a summary only when the user requests a map edit and the summary is cleared for the map's audience.
Permission to share within a workshop does not cover a portable map. Keep private notes out.

Match the diagram, view and stable node or relation ID against the revised source. For a gap between messages, record both IDs in order.
For example, “What if the worker stops after `saved` but before `ack`?” survives renumbering if the same exchange still occurs.
Check sender, receiver, operation, branch and outcome. If a target disappears, changes meaning, becomes ambiguous or switches order, leave the question open for review.
Never move it by caption, position or step number alone.

In the target's `details` or primary Markdown, separate the observed behavior, open question and any agreed decision. Preserve sources, links and colors.
After rebuilding, reopen the map and check that the selected target still explains the same event.

## 3. Inline `materials` and Markdown organization

- **Packaged vs linked:** declare `materials` inline on `nodes[]`, `relations[]`, or root `materials` in `<topic>.mjs` (paths relative to `<topic>/`).
  String `'materials/<slug>.md'` (or `'materials/api.md#retry'`) embeds portable UTF-8 `.md` (supports relative `.png`/`.jpg`/`.webp`; `.markdown` is rejected; YAML frontmatter is hidden).
  Use `{ original: 'materials/run.html' }` (topic-relative) or `{ sourcePath: 'reports/run.html' }` (root-relative; requires `source_root` from `<repo>/.locus-map` or `view --source-root <DIR>`) for live disk reads.
- **Organization:** derive kebab-case `<slug>.md` from element IDs; combine coupled subcomponents via `#heading-id` anchors; put rare relation docs in `<markdown_dir>/edges/` and split >~10 node docs into subfolders (`materials/components/`).
  Never name a helper `.mjs` or `.excalidraw` after its enclosing folder. Edit bound `.md` files in place and delete map-owned orphans on rename.

## 4. Keep diagrams out of the Inspector

Never bind a diagram to a node or relation through `materials`, even after Markdown or through a shared helper.
Keep separate diagrams as library pages. Use `[[links]]` for the folded corner, `sources` for inferred links on `main`, or `chain.links` between views.
Preserve citations and intentional navigation when replacing an attachment. Keep any existing useful note or Markdown and retain the original drawing.

Check the built document for attachments generated by helpers. Expect `true` before delivery. If it prints `false`, fix the author source and rebuild.

```sh
# From the project root, set MAP_FILE to the saved or candidate document under review.
jq -e 'all(.model.reading.files[]?; .kind != "canvas")' "$MAP_FILE"
```

If a linked card still opens a diagram, check the running Viewer version and **Viewer settings → Preview linked diagrams**.
Never enable previews. Test with the default setting off in a clean session if needed. Preserve the reader’s preferences. A click on the card should show its text in place. Only the corner follows the link.
