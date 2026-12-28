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

- **Choose the original first.** When an existing Markdown file or section answers the question, open it directly. For a task, put its actual source-root-relative `task.md` in `materials[0]` as `{ sourcePath: taskPath }`. Listing it only in `sources` hides the statement behind **Sources**. Use the canvas label as the card name.
- **Write a focused note when needed.** For a brief answer without supporting Markdown, use `details` without repeating the title. If readers need supporting documents, put a card-specific `materials/<slug>.md` first and attach relevant documentation and ADRs after it. For example, the Orders card in `overview/overview.mjs` can use `materials/orders.md` to explain who owns retries, followed by the decision that sets the limit. Write a separate note in another view when it answers a different question.
- **One text owner per element (`details` XOR `.md`):** give each node or relation **either** inline `details` (`detailsFormat: "commonmark-v1"`, with zero `.md` files in `materials` — ideal for compact `.mjs` maps and almost all `relations`) **or** a primary Markdown file in `materials[0]` without `details`. Never duplicate prose across `details` and `.md`. Inline `details` alongside `materials` is valid only when every attachment is non-Markdown (`canvas` or `.html`).
- **`materials[0]`:** primary `.md` opened on click (`materials/<slug>.md` or a qualifying repo doc). Free-form Markdown of any natural length is valid — even a 4–6 line element-specific note in `materials[0]` ahead of a shared ADR or spec in `materials[1]` — without forcing boilerplate section headings.
- **`materials[1..n]`:** optional supporting repo docs, ADRs, HTML reports, or child diagrams (`{ sourcePath: "docs/adr/ADR-001.md" }`, max `12` per element, `128` files per bundle) listed in **Attached files · N** and the sticky header `1/N` picker.
- **`sources`:** exact `path:line-range` citations (editor and **Copy path** actions with `source_root`). State missing evidence explicitly. Optional `--citation-bindings <FILE>` checks local line ranges (`claims` stay `"unverified"`).
- **Existing repo docs:** link `{ sourcePath: "docs/auth.md#token-refresh" }` **only** when it explains that element, lands on `#heading-id`, and adds substance beyond the card label. Reject generic `README.md` overviews (`ORIGINAL_MATERIAL_*` warns on missing targets); write a focused topic-local `.md` instead.

## 3. Inline `materials` and Markdown organization

- **Packaged vs linked:** declare `materials` inline on `nodes[]`, `relations[]`, or root `materials` in `<topic>.mjs` (paths relative to `<topic>/`).
  String `'materials/<slug>.md'` (or `'materials/api.md#retry'`) embeds portable UTF-8 `.md` (supports relative `.png`/`.jpg`/`.webp`; `.markdown` is rejected; YAML frontmatter is hidden).
  Use `{ original: 'materials/run.html' }` (topic-relative) or `{ sourcePath: 'reports/run.html' }` (root-relative; requires `source_root` from `<repo>/.locus-map` or `view --source-root <DIR>`) for live disk reads.
  Up to `16` depth-1 `.locus-map.json`, `.excalidraw`, or `.mjs` canvases can be attached as supporting files.
- **Organization:** derive kebab-case `<slug>.md` from element IDs; combine coupled subcomponents via `#heading-id` anchors; put rare relation docs in `<markdown_dir>/edges/` and split >~10 node docs into subfolders (`materials/components/`).
  Never name a helper `.mjs` or `.excalidraw` after its enclosing folder. Edit bound `.md` files in place and delete map-owned orphans on rename.
