# Inspector policy, materials, and source grounding

Settings merge `<library>/settings.toml` over `~/.locus-map/settings.toml` and defaults (`"$MAP_BIN" settings --json`; `LOCUS_MAP_USER_SETTINGS=0` / `LOCUS_MAP_USER_SETTINGS_FILE` control user lookup).
Keep `settings.toml` separate from `locus-map.toml` (navigation), `~/.locus-map/projects.toml` (workspace tabs), and `.locus-map/preferences.md` (drawing habits).

## 1. `settings.toml` Inspector policy (`version = 1`)

| Key | Values (default first) | Effect and non-blocking warnings on internal nodes |
| --- | --- | --- |
| `inspector.allow_note` | `true`, `false` | Allows inline `details` (`false` warns `INSPECTOR_NOTE_DISALLOWED` and promotes `markdown = "optional"` to `"required"`). |
| `inspector.markdown` | `"optional"`, `"required"`, `"dedicated"` | `"required"` expects `materials[0]` `.md` (`INSPECTOR_MARKDOWN_MISSING`). `"dedicated"` requires topic-local `.md` under `markdown_dir` (`INSPECTOR_MARKDOWN_LOCATION`). |
| `inspector.markdown_dir` | `"materials"`, `"."`, or topic subfolder | Topic-relative folder for `.md` notes outside `archive`, `artifacts`, `builds`, `source`, `helpers`, `data`, `drafts`. |

Relations, external nodes, and task cards are exempt from `INSPECTOR_*` warnings. If all keys report `source: "defaults"` and descriptions were left open, ask one concise question only when it changes deliverables.

## 2. Element roles, citations, and existing-doc relevance

Cover every semantic node and relation in interactive maps unless narrowed. Keep the decisive action, direction, and branch guard visible with Inspector closed, using the reader's requested language.

- **`details` (`detailsFormat: "commonmark-v1"`):** concise added value — ownership, validation rule, invocation/reply, or failure mode. Never repeat the card text.
- **`materials[0]`:** primary `.md` summary opened on click (`materials/<slug>.md` or a qualifying repo doc).
- **`materials[1..n]`:** optional supporting repo docs (`{ sourcePath: "docs/adr/ADR-001.md" }`, max `12` per element, `128` files per bundle) in the Inspector header picker.
- **`sources`:** exact `path:line-range` citations (**Open in Zed** / **Copy path** with `source_root`). State missing evidence explicitly. Optional `--citation-bindings <FILE>` checks local line ranges (`claims` stay `"unverified"`).
- **Existing repo docs:** link `{ sourcePath: "docs/auth.md#token-refresh" }` **only** when it explains that element, lands on the `#heading-id`, and adds substance beyond the card label.
  Reject generic `README.md` overviews (`ORIGINAL_MATERIAL_*` warns on missing targets); write a focused topic-local `.md` instead.

## 3. Inline `materials` and Markdown layout

- **Packaged vs linked:** declare `materials` inline on `nodes[]`, `relations[]`, or root `materials` in `<topic>.mjs` (paths relative to `<topic>/`).
  String `'materials/<slug>.md'` (or `'materials/api.md#retry'`) embeds portable UTF-8 `.md` (supports relative `.png`/`.jpg`/`.webp`; `.markdown` is rejected; YAML frontmatter is hidden).
  Use `{ original: 'materials/run.html' }` (topic-relative) or `{ sourcePath: 'reports/run.html' }` (root-relative; requires `source_root` from `<repo>/.locus-map` or `view --source-root <DIR>`) for live disk reads.
  Up to `16` depth-1 `.locus-map.json`, `.excalidraw`, or `.mjs` canvases can attach as floating previews.
- **Organization:** derive kebab-case `<slug>.md` from element IDs; combine coupled subcomponents via `#heading-id` anchors; put relation docs in `<markdown_dir>/edges/` and split >~10 node docs into subfolders (`materials/components/`).
  Never name a helper `.mjs` or `.excalidraw` after its enclosing folder. Edit bound `.md` files in place and delete map-owned orphans on rename.
- **Executive-summary body:** open with a 1-line role/verdict, follow with concise bullets on ownership, rules/boundaries, and failure modes, and add a closing `## Related documentation` (`Kind | Document | Why relevant`) table only when useful.
