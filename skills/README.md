# Locus Map skills

Locus Map ships three agent skills. Authoring is the default. Research and Risk-storming each need an explicit request.

- **[locus-map](locus-map/SKILL.md)** — default skill for `.mjs` maps (`draw-scene-v1`, C4, `task-card-v1`), revisions, audits, optional 2–3 drafts, `.excalidraw` sketches, and series.
  Delivers a `.locus-map.json` **draft with unverified claims** (or standalone `.excalidraw` sketch) grounded in `path:line` sources.
- **[locus-map-research](locus-map-research/SKILL.md)** — isolated workflow invoked **only on explicit user request** for independently reviewed R0–R7 claim packets, canonical `component`/`sequence`/`decision` views, or the supported ArchiMate subset.
- **[risk-storming](risk-storming/SKILL.md)** — prepare or facilitate a diagram-based risk workshop, or reconcile released notes. Use only on explicit request. A normal map audit stays with `locus-map`.

## Install the skills

Choose one installation. The npm package includes the files. Run `link-skills` once to
make them available to your agents. The [source installer](../CONTRIBUTING.md#install-from-a-source-checkout)
already creates the links.

```sh
# After the global npm installation, link all three skills in your home directory
locus-map link-skills --global
```

```sh
# Or install and link in one project, from its root
npm install @locus-forge/locus-map
./node_modules/.bin/locus-map link-skills
```

Both commands target Codex (`.agents/skills`) and Claude Code (`.claude/skills`).
Pass `--codex` or `--claude` to select one host. Use `--skill` for one name, for example
when earlier versions of the other skills are already installed.

```sh
# Add only the workshop to Codex for this project
./node_modules/.bin/locus-map link-skills --codex --skill risk-storming
```

Links follow upgrades in the same npm location. Rerunning the command keeps matching
links. It refuses occupied paths and linked parent directories. Check the reported
path before changing any existing copy, including one created by `skills add`.
If a write fails partway through, the command lists the links it created. Fix the
reported problem and rerun the same command to finish.

Open a new session and look for `$risk-storming` in Codex or `/risk-storming` in Claude Code.
For a local install run `./node_modules/.bin/locus-map doctor --json`, otherwise run `locus-map doctor --json`.
The `riskStormingSkillPath` field identifies the packaged entry
(`@locus-forge/locus-map/risk-storming-skill`) or is `null` if a resource is missing.
It does not check the host links.

## Risk-storming

> Use risk-storming to prepare a session on the proposed change to our queue worker.
> Give me the views to use and a private note prompt. Stop before collecting responses.

Use the [facilitator instructions](risk-storming/SKILL.md) offline with a diagram or a short
description. Participants keep their own notes private until the round closes.
Reconcile only what they release for the intended audience into a [separate register](risk-storming/assets/register.md).
The [worked example](risk-storming/references/recovery.md) shows why the order of two messages
can suggest a test without establishing a defect. No viewer session or research run is required.

## Project conventions

- **Topics:** `.locus-map/<topic>/<topic>.mjs` builds `<topic>.locus-map.json` (or `<topic>/<topic>.excalidraw` stands alone for visual-only sketches); remarks live in `<topic>.feedback.md`.
- **Settings:** store reusable drawing habits in `.locus-map/preferences.md` and Inspector policy (`mode`, `markdown_dir`) in `settings.toml`.

Try a prompt in your repository:

> Use `locus-map` to trace what happens when a user submits an order, from the HTTP handler to storage, with code citations on each step and handoff.
