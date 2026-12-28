# Locus Map

**Explore a codebase through an interactive architecture diagram.** Select a
component or an arrow to read its explanation and see the code it refers to.
Build diagrams from PlantUML or JavaScript with
[Locus Draw](https://github.com/locus-forge/locus-draw), rearrange them in
[Excalidraw](https://github.com/excalidraw/excalidraw) and share the layout,
notes and references in one `.locus-map.json` file.

[![Locus Map showing a C4 diagram of its builder and viewer. The selected Map viewer card opens a note and three code references in the Inspector.](docs/assets/locus-map-viewer.png)](docs/assets/locus-map-viewer.png)

## Install

```sh
# Requires Node.js 22.16 or later and npm
npm install -g @locus-forge/locus-map
```

## Create your first map

Run `locus-map doctor` to check PlantUML support for this example. If unavailable,
open the [saved map](https://raw.githubusercontent.com/locus-forge/locus-map/dev/.locus-map/architecture/map/map.locus-map.json)
with `locus-map view map.locus-map.json` after downloading it, or [build from JavaScript](docs/DIAGRAM-SOURCE.md).

Save [map.puml](https://raw.githubusercontent.com/locus-forge/locus-map/dev/.locus-map/architecture/map/map.puml)
in an empty folder. It’s the source for the C4 diagram above. Try changing
`"Reader"` to your team’s name, then run these commands in that folder.

```sh
# Building a map requires Chrome, Chromium or Edge on macOS or Linux
locus-map build --source map.puml --out-dir map
locus-map view map
```

Open the local address printed in the terminal. Select **Map viewer** and
expand **Sources** to see which files handle a click. Switch to **Edit**,
move a card and save. Your diagram is in `map/map.locus-map.json`.

## Map your own project

[Set up the skills for Codex or Claude Code](skills/README.md#install-the-skills)
and ask a question about your repository.

> Use the `locus-map` skill to show what happens when a user saves a document.
> Trace the calls from the Save button to storage and cite the relevant code.

[Example gallery](https://github.com/locus-forge/locus-map/blob/dev/.locus-map/README.md) · [Documentation](docs/index.md) · [Contributing](CONTRIBUTING.md)

## License

[MIT](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

Locus Map is an independent project and is not affiliated with Excalidraw.
