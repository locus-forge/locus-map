---
design_system: locus-map
version: 1.0.0
direction: drafting-table-technical-atlas
surface_mode: operate+read
tokens_owner: src/viewer/theme.css
typography:
  sans: "'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'LocusSans', sans-serif"
  mono: "'LocusMono', 'Cascadia', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
  offline_assets:
    - /fonts/Assistant/Assistant-Regular.woff2
    - /fonts/Assistant/Assistant-Medium.woff2
    - /fonts/Assistant/Assistant-SemiBold.woff2
    - /fonts/Assistant/Assistant-Bold.woff2
    - /fonts/Cascadia/CascadiaCode-Regular.woff2
palette:
  light:
    ground: "#f4f3ef"
    surface: "#ffffff"
    subtle: "#eceae4"
    surface_hover: "#eae7df"
    border: "#dcd9d0"
    border_strong: "#c5c1b5"
    text: "#1c1e21"
    muted: "#5c6066"
    accent: "#1d5c63"
    accent_hover: "#16484e"
    on_accent: "#ffffff"
    accent_soft: "#e6f2f3"
    accent_border: "#b3d4d7"
    accent_ink: "#144348"
    focus: "#1d5c63"
    path: "#c45d27"
    warn_bg: "#fef5e4"
    warn_border: "#e4c486"
    warn_text: "#7a4b00"
    dirty_bg: "#fff0ad"
    danger_bg: "#fdecec"
    danger_border: "#e8b3af"
    danger_text: "#962626"
    success_text: "#1f6b43"
    tooltip_accent: "#b3d4d7"
    minimap_bg: "#f8f7f3"
  dark:
    ground: "#141619"
    surface: "#1b1e23"
    subtle: "#242830"
    surface_hover: "#2a2f39"
    border: "#2f353f"
    border_strong: "#434b59"
    text: "#eceef2"
    muted: "#9ba3b0"
    accent: "#5ec2c6"
    accent_hover: "#7ad3d6"
    on_accent: "#0d1517"
    accent_soft: "#1a3135"
    accent_border: "#2c555c"
    accent_ink: "#a2e3e6"
    focus: "#5ec2c6"
    path: "#e3824d"
    warn_bg: "#2d2314"
    warn_border: "#6b5224"
    warn_text: "#f3cc82"
    dirty_bg: "#3b2e16"
    danger_bg: "#2e1a1b"
    danger_border: "#6e3336"
    danger_text: "#f4a4a6"
    success_text: "#65c896"
    tooltip_accent: "#a2e3e6"
    minimap_bg: "#181b20"
radii:
  xs: 4px
  sm: 6px
  md: 10px
  pill: 999px
---

# Locus Map Design System — Drafting Table / Technical Atlas

## Direction and Philosophy

Locus Map is an **OPERATE + READ** workspace for engineers and agents inspecting architecture maps, tracing relationships, verifying `path:line` evidence, and making layout edits without silent semantic drift. The **Drafting Table** visual language separates quiet application chrome from the diagram canvas the way a warm drafting desk frames bright white technical paper:

- **Maximize the canvas.** Keep navigation and tools in one stable header. Group the project, current file and available source at the foot of Contents. Keep each path on one line with its actions. Changing pages must leave visible rows in place. Show versions in settings. Card links, build versions and routine status changes must never add a row above or below the drawing.
- **Chrome recedes (`--lm-ground`):** The single header and `Contents` rail sit on warm archival stone (`#f4f3ef` in light mode, `#141619` in dark mode) with `1px` hairlines (`--lm-border`), so the crisp diagram stage (`#ffffff` / Excalidraw dark canvas) owns visual priority.
- **One restrained accent (`--lm-accent`):** Deep archival teal (`#1d5c63` light / `#5ec2c6` dark) handles active states, interactive links, and unified keyboard focus rings (`--lm-focus`). Warm sienna (`--lm-path`) marks path-finder traces; amber (`--lm-warn-*`) and crimson (`--lm-danger-*`) are reserved strictly for diagnostics, unsaved state, and errors.
- **No competing left-bar stripes:** Selected rows in `Contents` and outlines use calm tinted pills (`--lm-accent-soft` + `--lm-accent-ink`) instead of heavy `3px` colored edge bars.
- **Engine-agnostic shell tokens:** All `--lm-*` tokens govern only viewer chrome and reading surfaces; saved diagram geometry and native Excalidraw card templates remain versioned separately.

## Typography (Offline-First)

Every UI stylesheet consumes `--lm-font` and `--lm-mono`, backed exclusively by local `.woff2` files already prepared into `public/fonts/` by `scripts/prepare-assets.mjs` (zero external CDN requests):

- **UI Sans (`--lm-font`):** Prefers installed `IBM Plex Sans` or native system UI sans (`-apple-system, BlinkMacSystemFont, 'Segoe UI'`) for consistent Latin and Cyrillic optical sizing, falling back to offline bundled `LocusSans` (`/fonts/Assistant/Assistant-{Regular,Medium,SemiBold,Bold}.woff2`, weights `400–700`) on headless/Linux environments.
- **Technical Mono (`--lm-mono`):** Offline bundled `LocusMono` (`/fonts/Cascadia/CascadiaCode-Regular.woff2`, Latin + Cyrillic) for file paths, `path:line` citations, CLI snippets, and version badges, with `font-variant-numeric: tabular-nums` on counts, zoom readouts, and provenance.

## Dark Mode Parity and Light Evidence Paper

Theme switching remains owned by the native Excalidraw toggle (`Alt+Shift+D` / main menu), never persisted in portable bundles (`docs/VIEWER.md`). When `.lm-viewer[data-theme="dark"]` is active:

- **Outer shell & canvas controls transition to Dark:** `:root:has(.lm-viewer[data-theme="dark"])` flips all `--lm-*` tokens to the dark Drafting Table palette (`#141619` ground, `#1b1e23` surface, `#eceef2` ink, `#5ec2c6` accent), including the header, viewer settings, `Contents` sidebar, minimap surface, legend popover and zoom controls.
- **Evidence cards remain crisp opaque light paper:** Per `docs/VIEWER.md`, `.lm-inspector`, `.lm-canvas-preview`, `.lm-html-preview`, `.lm-path-result`, and `.lm-item-menu` explicitly scope light paper tokens (`background: #fff; color-scheme: light`) so evidence prose, Markdown tables, KaTeX math, and embedded figures stay legible in both native canvas themes.

## Safe Choices vs. Deliberate Risks

- **Safe choices (standard, predictable):**
  - 4-stop radius scale (`4px`, `6px`, `10px`, `999px`) and single focus ring (`--lm-focus`).
  - Quiet inline file actions (`opacity: 0.42` at rest, `1` on row hover/focus-within; always `1` on touch devices) to reduce icon clutter without hiding affordances.
  - Note-only Inspector cards always open with their `Note` expanded regardless of persisted `notesHidden` state from Markdown cards.
  - Opt-in **Dock right / Float** toggle in the Inspector header preserves default floating/draggable/resizable ergonomics while giving long-document readers a non-occluding side rail.
- **Deliberate risks (brand personality):**
  - Warm archival stone (`#f4f3ef`) instead of cool generic SaaS gray (`#f8fafc` / `#f2f2f3`) — creates unmistakable visual separation between tool chrome and white diagram surfaces.
  - Deep archival teal (`#1d5c63`) paired with sienna path highlights (`#c45d27`) — replaces the legacy mix of 6 competing blues and purple `#6035b5`.

## Token Ownership

- **Single owner:** `src/viewer/theme.css` owns all `--lm-*` declarations, `@font-face` rules, dark-mode shell tokens, and light-paper card token scopes.
- **Rule for stylesheets:** `src/app.css` and `src/viewer/**/*.css` must consume semantic `--lm-*` tokens rather than introducing ad-hoc hex colors, system font overrides, or extra radius stops.
