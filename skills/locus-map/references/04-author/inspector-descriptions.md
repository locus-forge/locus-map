# Inspector element descriptions and Markdown authoring

Use this reference when planning, creating, or revising element descriptions (`details` and `materials`) for interactive Locus Maps.
The goal is one clear answer per clicked node or arrow without generic repository links, duplicate notes, or unorganized folders.

## 1. Check effective settings at intake

Run `"$MAP_BIN" settings --json` (read-only) before planning element descriptions.
Settings come from two identical TOML files, merged per key (`library` overrides `user`, which overrides built-in defaults):

- **User tier:** `~/.locus-map/settings.toml` (disabled with `LOCUS_MAP_USER_SETTINGS=0`, overridden with `LOCUS_MAP_USER_SETTINGS_FILE`).
- **Library tier:** `<library>/settings.toml` (for example `<repo>/.locus-map/settings.toml`, an external registered folder, or `~/.locus-map/maps/settings.toml`).

Keep `<library>/locus-map.toml` for Viewer catalog/navigation metadata, `~/.locus-map/projects.toml` for registered project tabs, and `.locus-map/preferences.md` for reusable drawing choices.

| Key | Allowed values | Default | Meaning |
| --- | --- | --- | --- |
| `version` | `1` (root, optional) | `1` | Schema version integer. |
| `inspector.allow_note` | `true`, `false` | `true` | Whether explicit inline `details` notes are allowed on internal nodes. |
| `inspector.markdown` | `"optional"`, `"required"`, `"dedicated"` | `"optional"` | `"optional"`: inline notes default, Markdown optional. `"required"`: primary Markdown required on internal nodes (prefer strictly relevant existing repo doc, else create under `markdown_dir`). `"dedicated"`: topic-local Markdown (packaged `.md` or linked `{ original }` / `{ sourcePath }` under the topic) required inside `<markdown_dir>`. |
| `inspector.markdown_dir` | `"materials"` (default), `"."` (topic root / semantic subfolders), or any clean topic-relative folder outside reserved lifecycle folders (depth <= 6, length <= 128) | `"materials"` | Topic-relative folder for newly created Markdown descriptions (`"materials"` is the recommended default bucket for flat topics; `"."` lets domain subfolders colocate `.md` notes directly under `<topic>/`). |

When `allow_note = false` and `markdown = "optional"`, `derived.effectiveMarkdown` becomes `"required"` so internal nodes cannot be left without a description.

### When settings are unconfigured

If every key reports `source: "defaults"` and the user's request did not specify description preferences, ask **one concise question** before authoring:

- Should element descriptions be short inline notes (default), links to strictly relevant existing docs with newly created Markdown for gaps, or dedicated topic-local Markdown without inline notes?
- Should that choice apply only to this library (`<library>/settings.toml`) or globally (`~/.locus-map/settings.toml`)?

If the user does not answer or the run is non-interactive, proceed with the built-in defaults (`allow_note = true`, `markdown = "optional"`, `markdown_dir = "materials"`).

## 2. Four-point relevance gate for existing repository docs

Before attaching an existing repository document as `{ sourcePath: '...' }` (or with `#heading-id` for a multi-topic guide), verify all four criteria:

1. **Specificity:** It specifically explains this component, step, or decision.
2. **Question match:** It answers the question implied by selecting this element.
3. **Direct landing:** Opening it (or its `#heading-id` anchor) lands the reader directly on the relevant section.
4. **Added value:** It provides useful detail beyond the visible canvas label.

Reject generic READMEs, top-level overviews, or passing mentions. When no existing doc passes all four checks, write a focused topic-local `.md` file under `<topic>/<markdown_dir>/` (or directly in `<topic>/<domain>/` when `markdown_dir = "."` or that folder is the configured `markdown_dir`).

## 3. Organize topic-local Markdown cleanly

- **Respect existing topic layout first:** Check existing `materials` bindings and topic folders before creating any file. Preserve topic subfolders such as `<topic>/<domain>/` when they match the configured policy. Use `markdown_dir = "."` for descriptions across several such folders in dedicated mode. For new flat topics (default `markdown_dir = "materials"`), `<topic>/materials/` remains the recommended bucket so the topic root stays uncluttered and skipped by library scanning.
- **Update in place:** On revisions, edit the bound file in place instead of creating duplicates. On rename or removal, explicitly rename or clean up map-owned orphan files (never delete unrelated repository docs).
- **Avoid namesake helper collisions in domain subfolders:** Outside ignored directories (`materials/`, `source/`, `data/`, `helpers/`, `archive/`, `artifacts/`, `builds/`, `__pycache__/`, `node_modules/`), `Contents` only adds a folder when it contains a namesake primary file (`<dir>/<dir>.{locus-map.json,mjs,puml,excalidraw}`). Plain `.md` notes and non-namesake scripts (`run.mjs`, `eval.py`) never create `Contents` rows or `Library warnings`, but never name a non-map helper `.mjs` or scratch `.excalidraw` after its enclosing folder, and do not place child maps inside reserved directory names (`data/`, `source/`, `drafts/`).
- **Readable kebab-case slugs:** Derive `<slug>.md` from the semantic element ID: lowercase, replace `.`, `_`, `:`, and whitespace runs with `-`, collapse repeated hyphens, and trim leading/trailing hyphens. Resolve case-insensitive collisions deterministically (for example `-2` or a role prefix).
- **Semantic `#heading-id` grouping:** Group a component and its owned subcomponents or tightly coupled children inside one `<component>.md` file addressed via `#subcomponent` anchors whenever it improves reading coherence. Note the canonical `readingLimits.files = 128` bundle limit (`src/contract/readingMaterials.js`, covering both packaged and linked files) as a platform ceiling — there is no artificial 64-node cap, subfolders organize readability without raising `128`, and semantic `#heading` grouping keeps large maps comfortably within the limit.
- **Subfolders (`> ~10` files) and `edges/`:** When a flat `<markdown_dir>/` holds more than roughly 10 Markdown files, organize node docs into semantic subfolders (for example `materials/components/`, `materials/flows/`). Relations (`edges`) keep concise inline `details` by default; when a relation warrants its own Markdown file, place it in `<markdown_dir>/edges/` (or `edges/` when `markdown_dir = "."`) to keep edge docs separate from node docs.
- **Optional unattached index (`<topic>/materials/README.md`):** When using a dedicated bucket folder (such as `materials/`) with more than ~10 files, maintain a short unattached Markdown index cataloging described nodes, grouped `#heading` anchors, `edges/` entries, and linked existing repo docs. Update it in place on revisions; because it is unattached, it consumes 0 of the 128 attached-file slots. Skip creating a root `<topic>/README.md` index solely for this catalog in root-colocated (`markdown_dir = "."`) topics.
- **Packaged vs linked Markdown:** Prefer packaged topic-local `.md` strings (`'materials/<slug>.md'` or `'<domain>/<slug>.md'`) when notes include relative local images/plots or need offline `.locus-map.json` portability; `.markdown` is rejected when packaging. Use `{ original: '<domain>/<slug>.md' }` (relative to `<topic>/`) or `{ sourcePath: '...' }` when live disk reads without rebuilding or linking canonical repo docs matter more than inline images and offline bundling. Use `{ original }` when the builder can resolve the topic under a source root. It never infers the home directory or filesystem root. A `{ sourcePath }` reference is already root-relative and needs a binding for live reading.

## 4. Default content structure: executive-summary bullets

When writing a new component Markdown description under `<topic>/<markdown_dir>/`:

- Open with a **1-line role or verdict** stating what the element owns or decides.
- Follow with concise, scannable bullets covering ownership/responsibilities, key rules or boundaries, and significant failure modes or constraints.
- Omit empty `Inputs / Outputs / Result` boilerplate and avoid repeating the visible card label.
- Keep exact `path:line-range` citations in the element's `sources` array rather than duplicating raw source lines inside prose.

### Optional closing `## Related documentation` table

When useful further reading exists, close the Markdown document with a compact table and omit the section when empty:

```markdown
## Related documentation

| Kind | Document | Why relevant |
| --- | --- | --- |
| ADR | 'docs/adr/ADR-001.md' | Records the primary-document selection rule |
| External | [C4 Checklist](https://c4model.com/diagrams/checklist) | Shared diagram review checklist |
```

Keep roles strictly separated across the element:

- **`materials[0]`:** Primary component summary (`<topic>/<markdown_dir>/<slug>.md`, or a strictly relevant existing doc under `markdown = "required"`). External `https://` links inside Markdown are directly clickable.
- **`materials[1..n]` (optional):** Local repository Markdown documents (ADRs, specs, dependency docs) readers may want to inspect in full inside the Inspector header path picker, within `readingLimits.perItem = 12` (attached as `{ sourcePath: '...' }` after the primary file so they do not displace it).
- **`sources`:** Exact `path:line-range` code citations and corroborating local files rendered in the collapsible **Sources** section.

## 5. Build checks and Viewer behavior

Builds evaluate `settings.toml` automatically and emit non-blocking `severity: "warning"` checks on **internal semantic nodes** (excluding relations, external nodes, and task cards):

- `INSPECTOR_NOTE_DISALLOWED`: flags internal nodes with explicit `details` (or `body` in `draw-scene-v1`) when `allow_note = false`.
- `INSPECTOR_MARKDOWN_MISSING`: flags internal nodes whose `materials[0]` is missing or not Markdown when `effectiveMarkdown` is `"required"` or `"dedicated"`.
- `INSPECTOR_MARKDOWN_LOCATION`: flags internal nodes whose primary Markdown in `"dedicated"` mode is not topic-local Markdown (packaged `.md` or linked `{ original }` / `{ sourcePath }` inside the topic) under `<markdown_dir>/` (or anywhere inside the topic outside reserved lifecycle folders when `markdown_dir = "."`).
- `ORIGINAL_MATERIAL_MISSING` / `ORIGINAL_MATERIAL_HEADING_MISSING`: non-blocking build warnings emitted when a linked `{ original }` or `{ sourcePath }` file is missing/unreadable under the source root or lacks its referenced `#heading-id`.

Warnings appear in stderr, returned CLI diagnostics, and `check.json`. See `docs/DIAGRAM-SOURCE.md` for details and `docs/VIEWER.md` for duplicate card-face `Note` suppression and offline linked-Markdown fallback.
