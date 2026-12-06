# Choose card presentation

Run `locus-map doctor --json` and read `references/presentation-profiles.md` relative to the
returned `drawSkillPath` URL. Compare the Draw specimens, then follow the chooser to its
per-node appearance reference and icon catalog.

## Select the profile by diagram role

| View purpose | Default profile | Opt-in / specialized alternative |
| --- | --- | --- |
| Standard C4 architecture (Context, Container, Component) | `c4-reference-v1` | `c4-modern-v2` only when colored modern C4 cards are explicitly chosen |
| Workflows, pipelines, roadmaps, grouped overviews | `editorial-v4` | `editorial-v2` for light compact cards |
| Canonical local task list (`locus-map build --tasks-dir`) | `task-card-v1` (single vertical column) | Simplified editorial profile for multi-column grouped task boards |

- Prefer **`c4-reference-v1`** for architecture overviews: it keeps familiar C4 shapes (blue owned elements, cylinders for data stores, muted grey for external participants, dashed boundaries) without rainbow fills, badges, or icon clutter.
- Keep editorial boards **neutral by default**: reserve `accent` and `tone` (`negative`, `caution`, `positive`) for 1–3 high-signal cards, never as arbitrary decorative variety.
- Set `iconId` only when it literally disambiguates sibling nodes of the same role, up to 3–5 explicit icons per view. Leave `iconId` unset to use the profile's default glyph otherwise.

## Minimalist 3-slot card anatomy

Keep cards clean and immediately scannable by matching the profile's actual slots without stacking decorative metadata:

1. **Standard C4 (`c4-reference-v1`)**: renders `«role»` stereotype above **`Title` (`label`)** → optional `[Technology]` → **Essence (`body`)** (plus claim status row only when non-current).
2. **Editorial & modern C4 (`editorial-v4`, `c4-modern-v2`) — minimalist 3-slot layout**:
   - **Title (`label`)**: recognizable entity, action, or task name. On multi-column grouped task boards, put the task ID directly in `label` (for example, `T-264 · Markdown grounding corpus`), not buried in a footer slot.
   - **One role/metadata line**: either `[Type: Technology]` (`c4-modern-v2`) or one concise editorial `technology` subline (module, key type, or single status/progress value). Never stack `iconId` + `badge` + `[Type: Tech]` + uppercase `tag` + `body` + status on the same card.
   - **Essence (`body`)**: 1–2 short lines explaining what the element does or delivers. Move detail, file paths, and edge cases to `details` (Inspector).
3. **Canonical task list (`task-card-v1` via `--tasks-dir`)**: header metadata, complete title, description, and optional expected outcome.

## Restraint with tags, folded corners, and badges

- **Tags (`tag`)**: leave `tag` unset unless it carries a self-evident, uniform axis across cards (such as `STEP 1`, `STEP 2`). Avoid cryptic ALL-CAPS shorthand like `INPUT · TODAY` whose meaning cannot be inferred from the card.
- **Folded-corner document shape (`shape: "document"` / default `kind: "artifact"` styling)**: preserve source-backed semantics (`kind: "artifact"` stays `"artifact"` — never relabel an artifact as `kind: "component"` just to hide the corner). Instead, set `shape: "card"` on a profile that admits node appearance overrides, or choose a presentation that keeps a plain rectangular silhouette unless distinguishing physical documents/files from runtime components is load-bearing and explained in the legend and anatomy note.
- **Single status slot & badge discipline**: state status/priority/progress **once** — never duplicate the same state across `badge`, `technology`, and `tag` (for example, `planned · p1` + `Plan reviewed` + `PLAN READY`). In equal-width grids using `editorial-v4` or `c4-modern-v2`, avoid combining `badge` pills with varying title lengths: a badge stays inline next to short titles but drops onto a second line under slightly longer titles, breaking list rhythm.

## Add a bottom card-anatomy annotation

Whenever a diagram uses non-trivial editorial cards, custom colors, shapes, or dashed/solid border rules, add a compact 1–2 line bottom reading guide near `page.legend` explaining **what each card line, shape, fill, and border means** (for example: `Card anatomy: Title → Module / Status → Responsibility · Dashed border = proposed`). Put this guide in **`page.footer`** on foldable `readingTree` views (or `page.notes` only on non-`readingTree` canvases), because `page.notes` (`role: 'note'`) disables foldable reading-tree projection in the viewer. A shape list in the legend alone does not explain card slots.
