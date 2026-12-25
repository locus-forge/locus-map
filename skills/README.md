# Locus Map skills

Locus Map ships two agent skills:
- **[locus-map](locus-map/SKILL.md)** — default skill for `.mjs` maps (`draw-scene-v1`, C4, `task-card-v1`), revisions, audits, optional 2–3 drafts, `.excalidraw` sketches, and series.
  Delivers a `.locus-map.json` **draft with unverified claims** (or standalone `.excalidraw` sketch) grounded in `path:line` sources.
- **[locus-map-research](locus-map-research/SKILL.md)** — isolated workflow invoked **only on explicit user request** for independently reviewed R0–R7 claim packets, canonical `component`/`sequence`/`decision` views, or the supported ArchiMate subset.

## Install the skills

Installing Locus Map links or copies both skills so they are available, while agents still invoke `locus-map-research` **only when explicitly requested**:

```sh
# Global checkout install (installs locus-map CLI and both skills; research stays opt-in at invocation):
./install.sh --codex --claude

# Or per-project install with Node.js 22.20 or later:
npm install @locus-forge/locus-map
npm exec --yes --package=skills@1.9.0 -- skills add \
  ./node_modules/@locus-forge/locus-map \
  --skill locus-map locus-map-research --agent codex claude-code --yes
```

- Open a new agent session after installing, and rerun the installer or `skills add` after upgrading `@locus-forge/locus-map`.

## Project conventions

- **Topics:** `.locus-map/<topic>/<topic>.mjs` builds `<topic>.locus-map.json` (or `<topic>/<topic>.excalidraw` stands alone for visual-only sketches); remarks live in `<topic>.feedback.md`.
- **Settings:** store reusable drawing habits in `.locus-map/preferences.md` and Inspector policy (`allow_note`, `markdown`, `markdown_dir`) in `settings.toml`.

Try a prompt in your repository:

> Use `locus-map` to trace what happens when a user submits an order, from the HTTP handler to storage, with code citations on each step and handoff.
