---
updated: "2026-12-30T22:49:02Z"
source_commit: "3cccd705191e"
update_event: "sync"
context: "changes=M files=8"
---

# Generic official Excalidraw viewer

`src/viewer/DiagramViewer.jsx` exports `DiagramViewer` (named and default). It uses
React 18 and official `@excalidraw/excalidraw` 0.18.1. No fixture/case registry is
imported. The only extra drawing surface is a pointer-transparent canvas for
transient highlights; it does not replace the official renderer.

## Component boundary

```jsx
<DiagramViewer
  model={prepared.model}
  scene={prepared.scene}
  assetUrls={prepared.assetUrls}
  onSceneChange={scene => { currentSceneRef.current = scene; }}
  onReady={officialAPI => { apiRef.current = officialAPI; }}
/>
```

The package does not export `DiagramViewer`; the bundled application mounts it
through `src/viewer/ViewChainViewer.jsx`, which passes every prop below.

**Installation inputs.** A changed value of an installation input listed below starts a
replacement: objects and functions compare by reference, `sourceDescription` by
its string value. Once the new inputs pass admission (below), the same mounted
editor receives a detached scene with `initialCamera` applied when supplied,
editor history is reset, the mode returns to View, and focus and path are cleared.
The following animation frame applies the requested initial framing when no `initialCamera` was supplied,
or synchronizes the displayed zoom with it, and then enables the controls.
Installation does not run conversion/restoration a second time. Keep every
reference stable while the document stays the same: a function or object created
during the parent's render is a new input on every render, so the camera and
history reset each time.

- `model`: validated supported semantic model (see [the model contract](MODEL-CONTRACT.md)). The viewer revalidates when building
  its indexes; invalid input is reported rather than used for cards.
- `scene`: full renderer-ready Excalidraw version-2 scene, normally returned by
  `createScene` or bundle preparation. It is an installation input, not a
  controlled-state prop. Keep its identity stable while receiving native edits.
- `initialFraming`: `fit` by default. The Tasks canvas uses `readable` to open a tall task column at reading zoom. A supplied camera takes precedence.
- `initialCamera`: optional `{ zoom: { value }, scrollX, scrollY }` applied at
  installation instead of Fit. The chain viewer passes a view's remembered camera.
- `sourceDescription`: optional source context. For `archimate-application-v1`,
  the HTML reading guide shows it after the model's description when the two
  differ. Pass the text the scene was created with. Other profiles with a
  [reading guide](#single-vertical-legend) show only the model's description.
- `inspectScene`, `resolveSelection`: optional replacements for the default drift
  check (`inspectSemanticDrift`) and selection resolver
  (`resolveSemanticSelection`). The chain viewer passes saved-scene variants.

**Other props** never start a replacement. While the installation inputs are
unchanged, the viewer uses their latest values; during a pending or refused
replacement it keeps the values installed with the current document.

- `assetUrls`: optional `Map<assetId, blobURL>` supplied by the bundle browser
  helper. The integration owns URL disposal. The viewer never fetches a remote
  fallback. Missing/broken images have a visible error. Version 1 supports card
  images; the adapter/bundle do not support on-canvas images. A scene image is
  never given a semantic mapping bypass.
- `onSceneChange`: receives a detached `{ type: 'excalidraw', version: 2,
  source: 'locus-map', elements, appState, files }`. All actual edits are reported,
  including edits that fail semantic drift validation. Parent export must validate
  this current snapshot and cannot retain/export an earlier valid one silently.
  Presentation state uses the bundle's allowlist; selection, viewport, mode,
  popup, highlight, collaborators, and tools are omitted. Scene embedding defaults
  off. Unreferenced native file-cache entries are omitted. Unchanged snapshots
  are deduplicated. Old-model emissions are suppressed during installation.
- `onReady`: optional, receives the official imperative API after the first
  successful installation; called once per mounted API. At each installation,
  `onSceneChange` first receives the installed snapshot, then the first
  installation calls `onReady`; both run before the animation frame that applies
  Fit (or synchronizes the displayed zoom with `initialCamera`) and enables the
  controls. Neither signals that framing is complete.
- `toolbarTarget`: optional DOM element that receives the interaction toolbar
  (View/Edit, **Options** with the item picker and theme, **Path** and the hint)
  through a React portal. The camera controls (`−`, zoom percentage, `+`,
  **Readable**, **Fit**) stay in the canvas stage, as does the `ⓘ` legend button
  when available.
- `statusTarget`: optional DOM element that receives, through a React portal, the
  warning-level diagnostics that scene inspection reports for a valid scene, such
  as a route search that stopped early. Drift, refused-replacement and Edit-mode
  area warnings stay in the canvas stage. Without a target, both the toolbar and
  these warnings render inside the viewer.
- `detailTargets`, `onOpenDetails`: optional map from a semantic ID to its linked
  detail view, and the callback that opens it. Together they show drill-down
  markers with the destination name available on hover and keyboard focus.

The parent supplies a sized container (recommended height at least 440px), file
loading and export controls. The viewer owns only view/edit mode and inspection.

Incoming documents stage async admission and scene coherence before replacing
the installed editor inputs. A failed replacement shows an open error while
keeping the previous model, exact scene, camera, callback ownership, asset URLs
and native editor. Inspection is paused and its history is cleared while the
refusal is visible, so no card can imply that the refused model was installed;
dismissing the refusal re-enables inspection of the retained diagram. Focus moves
from a removed card to its usable opener or the canvas without stealing a later
reader-selected control. Pending props never relabel old scene callbacks. Cue
labels hit their derived painted bounds after native arrow reflow. In **View**,
selecting either the arrow or bound cue opens the same canonical relation and
displays its exact full condition immediately, including after portable reopen.
Do not set a React `key` based on mode; this would destroy native edits/history.
Use immutable model/scene inputs; mutating an existing prop in place does not
request reinstallation.

## Interaction and persistence

In **View**, click a card or use the keyboard item picker to read its details.
Drag to pan and use the wheel to navigate. **Edit** keeps Excalidraw's native
selection and tools. Changes to placement and style can persist. Changing a
semantic label, identity or relation direction requires reconciling the source
and rebuilding the model.

### Copy text from the canvas (2026-12-30)

In **View**, pause the mouse over a letter for 300 ms. When the text cursor
appears, click to select a word or drag to select a passage. Continue into
another paragraph without releasing the button or pausing again.
Press **Cmd+C** on macOS or **Ctrl+C** on Windows and Linux
to copy the selected text. Press **Escape** to clear the selection.

For example, click **Intake API** immediately to open the card. To copy
**API**, pause over the **A** first. A quick drag still pans the diagram,
even if you hold the button down longer than 300 ms. To pan after the text
cursor appears, hold **Space** or start on the card's blank area.

Drag down or up a list to copy the selected parts of the first and last
blocks and the text between them. The clipboard keeps line breaks inside a
label and puts a blank line between labels. Move back toward the starting
point to shorten the selection.

The viewer reads blocks from top to bottom, breaking ties from left to
right. It includes intervening blocks that overlap the horizontal span of
the two endpoints. In a branching diagram, check the highlight before
copying. The viewer does not infer a reading path from arrows.

You can select text on cards and arrows, in standalone drawings and in
[floating diagrams](#floating-diagrams). The text needs no Inspector
entry. Text inside an image has no selectable characters. Selection stays
in the browser and leaves the saved diagram unchanged.

### Share or discard unsaved changes

Move a card in **Edit** and open the yellow **Unsaved changes** control
beside **View** and **Edit**. Viewer messages stay in English even when
the diagram uses another language. The viewer keeps your draft in this tab.
It sends nothing to an agent automatically.

- **Copy prompt** summarizes the edits since opening this view. It names
  affected components and relations, describes text and layout changes, and
  identifies the document, view, model and source when known. Use the optional
  field to explain what you want the agent to change. That note goes only
  into the prompt. Paste the prompt before copying the image.
- **Copy PNG** copies the current draft as an image. Paste it into the same
  conversation. If clipboard access fails, use **Download PNG** and attach
  the file. Both actions render the full drawing with unsaved edits, up to
  1600 pixels on the longest side, without controls or selection marks.
- **Export edits** downloads a `.locus-map-edits.json` file with the opened
  and edited scenes, exact element changes, native IDs and diagnostics. Its two
  PNG previews use the same bounds and scale around the affected area. If
  rendering fails, the file still contains the scenes. A blocked semantic edit
  can still be shared. Native drawings also offer both PNG actions and edit export.

For example, copying a card can leave two shapes pointing to one model item.
Save stops because the viewer cannot tell whether the copy represents a new
item. The panel emphasizes the affected names. Tell your agent what the copy
should represent. For a new arrow, check which end is attached to which
shape. An arrow that looks connected can have a free end. Share **Export edits**
when the binding matters. The saved map does not contain the unsaved copy.

For a map built from a trusted `.mjs` file, the agent compares the draft with
the saved `.locus-map.json`, updates the authoring source and
[rebuilds the map](LOCAL-DOCUMENT.md#source-route-updates). Check the new
labels and connections before discarding the draft.

**Discard** immediately drops the document's unsaved edits and reopens the
saved version. A manual import returns to the opened file. With multiple edited
views, **Discard all** shows their count. Open each affected view to export its
changes before discarding. A failed reopen or a later edit during the workspace
reload keeps the draft open.

If the agent rebuilds the map, **Refresh library** discovers the new file.
A clean view updates in place and retains the page and selected card when they
still exist. A dirty view keeps its draft and write lock. Use **Discard** to
load the replacement when ready. A browser reload loses the in-memory draft.
For a single-file viewer, restart it if a rename replaced the file. For a
manual import, use **Open** on the rebuilt document.

A five-CSS-pixel maximum path displacement distinguishes click from drag,
including a pointer that returns to its starting position. Multitouch, modified
clicks, cancellation, and space-to-pan gestures cannot open details.

Hit routing tests rotated bounds and polylines; labels and images are only
geometric candidates. Every semantic identity, including bound text and sequence
lifelines, is resolved through the adapter. Small child shapes precede surrounding
component boundaries. Ambiguous native multiselection does not invent one card.
Semantic drift pauses cards and highlights. Open **Unsaved changes** to inspect the changes and admission diagnostics.

The official editor's main menu offers **Dark mode / Light mode**; its native
Alt+Shift+D shortcut also remains enabled. Theme is uncontrolled official editor
state, so the same mounted editor preserves it across View/Edit and new scene
installations. Theme is not saved in the model, scene callback or bundle; exports
retain the existing explicit light-export policy. No parallel theme engine is used.

The inspector deliberately remains an opaque white card with explicit dark text
in both native canvas themes. This keeps evidence text, status, links and images
readable without dimming or making the card transparent against a dark canvas.
Its light color-scheme is scoped to the card, not the official editor.

The inspector is a nonmodal, opaque overlay above the entire official
editor stacking context and the highlight layer. It defaults to a wide reading
card (`760 × 720 px`, capped to stage bounds on narrow or short viewports) for
documents and a compact auto-height card (`440 px` wide) for floating standalone
card notes, keeping each mode's full preferred width instead of shrinking into
a tight gap beside a card. Floating standalone notes keep their own saved width
and per-diagram window placement separately from documents. While the inspector
is already open, selecting another card of the same mode keeps the window
stationary and replaces only its content; switching between a standalone note
and a document restores or places that mode's window. After closing, reopening
on the same diagram restores that mode's last window position unless that rect
would substantially cover the newly selected item (more than 35% of its area)
and a clearer side is available—in which case it moves beside the selection
while keeping the reader's preferred size. If the anchor is unavailable, the
Inspector opens at the canvas edge. You can
[resize it immediately](#resizing-the-inspector-2026-12-26) or drag it over
the diagram. `Home` or **Return Inspector** clears the active mode's saved
position and places the card beside the current selection at its preferred
size. The [header](#minimalist-viewer-chrome) stays visible as you scroll.

### Minimalist viewer chrome

Viewer controls follow quiet, borderless chrome so diagram content and reading
notes stay primary:

- A [yellow Unsaved changes control](adr/ADR-006-2026-12-05-workspace-navigation-rows/ADR-006-2026-12-05-workspace-navigation-rows.md#status-beside-the-affected-control-2026-12-16)
  appears with **Discard** to the left of **View** and **Edit**. On narrow screens,
  hover over the indicator to read the full message. Saving or undoing the
  last edit clears the warning without shifting the canvas or **Contents**.
- The **Inspector header** keeps the yellow **Note** badge or the selection
  title on the same line as navigation and actions. Long titles end in an
  ellipsis. Hover to read the full name. At the minimum width of 280 pixels,
  a standalone note still fits **Back**, **Save layout to library** (for nodes),
  **Dock Inspector to right**, **Reading settings** and **Close**. A narrow
  tree card uses a plus or minus icon to expand or collapse its branch.
  If the canvas leaves too little room for these buttons, open **More Inspector
  actions** (…). **Close** stays visible. Press Escape to dismiss the actions.
  The [active file](#inspector-reading-order) sits beside the title when
  space permits and below it otherwise. Buttons retain visible keyboard focus.
- **Strict 1-row = 1-page `Contents` sidebar:** every row in `Contents` maps
  directly to a real page (built `.locus-map.json` view, `.excalidraw` sketch,
  or addressable `unbuilt` `.mjs` / `.puml` topic) with `aria-current="page"`
  when selected, zero empty folder wrappers, and no `groupFallback` jumps.
  Folder depth determines topic indentation, including folders without a page
  and `drafts/`. The [caption under each title](LOCAL-DOCUMENT.md#find-a-page-and-its-files)
  shows the folder and available source filename. Matching titles and folders
  gain more path detail for keyboard and pointer users. Active drafts appear inline with
  individual `DRAFT` pills sorted to the end of their nearest real parent page
  (or at top level when no final parent exists). Unbuilt topics open a dedicated
  [source and build screen](#local-topic-builds). When a reserved
  project main page (`<folder>/main/main.mjs` + `main.locus-map.json`) exists,
  it opens by default unless `locus-map.toml` overrides `entry`, pins as the
  first depth-0 row using its `model.title` (never wrapping unrelated topics),
  binds unambiguous single-document `sources` cards to [canvas links](#links-on-cards-2026-12-26) and
  Inspector previews in memory, and displays a non-blocking freshness notice
  with a copyable rebuild command whenever project topics change.
- **Library warnings** appear as a count in the header near **View**.
  Select it to see affected files, folders or settings and how to resolve
  each issue. The button stays available with **Contents** closed or the
  library empty. It disappears when the library has no warnings.
- **Clean View canvas:** keep live `Area layout` geometry warnings in **Edit**
  mode rather than overlaying them in **View**.

### Local topic builds

The owner chose an explicit **Build** action on **UNBUILT** so an operator can open a new map without leaving the viewer. Browsing and **Refresh library** stay free of script execution. Only a writable operator in a registered library can start a [supported topic build](LOCAL-DOCUMENT.md#build-an-unbuilt-topic). The server checks both launch credentials and resolves the topic from the catalog. The command shown for copying is never an execution input.

For example, select a trusted billing module and build it. The button stays disabled during the check. On success the saved diagram replaces the unbuilt history entry and selecting a card opens its regular Inspector. A failed build leaves the source visible with a recovery message. For a trusted draft script without a map export, **Build** runs the script and refreshes the list of existing files. The page reports script completion separately from opening a verified map.

### Inspector reading order

In View, selecting a [linked card](#links-on-cards-2026-12-26) opens its
own note or first assigned Markdown, including a linked original. If the
card has only other attachments, the first is available in the Inspector.
The picker retains the authored order. Selecting an unlinked element opens
its first material, including a [floating canvas](#floating-diagrams) for
a primary diagram. For text, the Inspector shows the selected item's
title and the active file in the sticky header. A standalone note has a
yellow **Note** badge in place of the title. Hover over the badge for
the selected item's name. Screen readers announce both the type and
the name. The note body keeps any headings its author wrote.

A local task uses its own `task.md` as the primary document, showing the
task title in the header, any textual frontmatter `description` as plain text,
and the complete rendered Markdown body. See the
[accepted viewer design decisions](decisions.md) for the rationale.

Markdown keeps its own headings, lists, pipe tables and
code. In CommonMark notes, packaged Markdown, and local task documents, use
`$x^2$` or `\(x^2\)` for inline LaTeX. For a separate equation, put `$$` or
`\[` and `\]` on delimiter lines around the formula. For example:

```markdown
The area is $A = \pi r^2$.

$$
\frac{dA}{dr} = 2\pi r
$$
```

When math delimiters overlap code, links, images, or literal HTML, the reader
keeps the ordinary Markdown rendering. A leading YAML metadata mapping is
hidden in the reading view. The Inspector shows the formatted document once.
A local viewer on `127.0.0.1` with an explicit or inferred source
root reads an assigned path-only Markdown file from disk when its material opens,
including read-only loopback links (`/?tab=...`, `/?cwd=...`, `/?project=...`,
and browser reloads). Opening a link keeps disk writes disabled.
Offline/imported portable files have no local source binding and show a notice
until opened from the local workspace; use packaged Markdown when readers need
the document in a portable copy. Static HTML opens inline. Assigned HTML
materials (both packaged reports with a `sourcePath` and path-only HTML
originals) offer **Preview HTML** (opening a lazy floating sandboxed `<iframe>`
over the canvas on click and unmounting on close; while keyboard focus sits
inside the opaque iframe, use the visible **×** button to close, or `Escape`
when focus is on the preview chrome) and **Open in browser ↗** when a bound
viewer can reach the original under `source_root`.

The Inspector header shows the active file's path relative to the source root,
including its folders. If no source path is available, the file name or
diagram title identifies the material. A single material needs no menu.
The viewer hides the `Packaged file` line when the header identifies the same
file relative to the saved map. It keeps the line for a missing source path
or a different original, even if both files are called `summary.md`. Without
a local binding, only identical path strings suppress the line.

For several materials, the sticky header path beside the title shows a tabular
`1/N` count badge (wrapping onto its own full-width header row up to `840px`
card width so titles stay readable) and the top of the card body shows an
independently collapsible **Attached files · N** list with `MD`, `HTML`, and
`MAP` kind tags for one-click switching. Open the header path menu to see all
files in assignment order with the current file checked. Choose a file from
either list to switch the document, outline and file actions together. In the
header menu, the arrow keys move between files, Home and End reach the first
and last entries, Enter selects a file, and Escape dismisses the list and keeps
reading the same file.

Each element keeps one primary text owner: either an inline author's note (on
note-only cards, rendered directly as unwrapped primary prose without a
collapsible **Note** wrapper or left blockquote border) or a primary Markdown
document in `materials[0]`. When a saved document or non-Markdown attachment
carries both an authored note and assigned materials, the collapsible **Note**
callout appears only with the primary material (the first Markdown on a
linked card when present, otherwise the first file).
On diagram card profiles, when a node has no `bodyFormat` and its `body` simply
repeats `technical.responsibility`, the Inspector and floating canvas preview
hide that redundant `Note` above readable non-canvas documentation (packaged
Markdown, packaged HTML report, or linked Markdown readable by the current
binding). Switching between assigned materials keeps `Note` suppression invariant.
If linked Markdown is offline or fails to load, the fallback `Note` remains
visible so the card is never blank. When a card with materials displays **Note**,
collapse or expand it from **Note**; this preference persists across cards
independently of **Attached files · N**.

Expand **Sources** to see citations and evidence. The heading gives the total
count. A citation alone does not establish that a claim has been verified.

When a node declares architectural `coverage` or governing `adrs`, the Inspector
opens in document-width mode with the component's title, a compact `ADR · N`
badge beside the title when ADRs are present, and an expanded collapsible
**Decisions · N** section (**Architectural coverage** when only `coverage` is
set) positioned after the primary note or reading material and before
**Sources**. Each ADR row displays its identifier, title, status badge
(`Proposed`, `Accepted`, `Superseded`, or `Deprecated`), optional
`Superseded by` lineage, summary, and covered scope, alongside **Copy path**,
**Reveal**, and preferred-editor actions when a `sourcePath` is declared.
Packaged or linked ADR Markdown files expand inline via **Read ADR** / **Hide
ADR** using the shared CommonMark reader and outline without entering the
material path picker or reflowing wrapped prose. Ungoverned nodes and
relationships render no Decisions markup and preserve compact standalone note
sizing.
Bare file paths in `sources` that exactly match a material's
`sourcePath` on the same element are omitted from the bottom **Sources**
disclosure so readers do not see the same file twice; when no distinct cited
sources or verified `evidence` records remain, **Sources** is omitted, and when
other sources remain, a brief note accounts for the omitted files already
attached above. Line-range citations and all verified `evidence` records always
remain in **Sources**.

In the local viewer, the editor button beside **Copy path** opens the active
material's original under the configured source root. Hover over the icon or
focus it to see the [selected editor](VIEWER-LAUNCH.md#choose-an-editor).
For a selected Markdown heading, Zed, VS Code and PyCharm receive the one-based
source line, including any hidden front matter. Without a selected heading the
action opens just the file. The header also offers **Reveal** when supported.
If the editor or the original is unavailable, the Inspector explains why.

Each relationship row gives its direction, source, action and destination; selecting
it opens its condition, endpoint controls and evidence.

In **View**, selecting a mapped node or relation opens its primary material or details.
In **Edit**, canvas clicks use Excalidraw selection and tools. Hold Cmd on
macOS or Ctrl on Windows and Linux and click the arrow stroke to select it inside
a labeled group. Open details deliberately with **Options → Inspect**. Clicking
the canvas again closes the Inspector.

Closing the card returns focus to its opener or to the canvas. Its Back control
revisits cards inspected on that canvas.

### Floating diagrams

Click an unlinked node or arrow whose first material is a diagram, or
select an attached diagram in the Inspector and choose **Preview diagram**.

**Viewer settings → Preview linked diagrams** is off by default. When enabled,
a click on a linked element without files previews its available destination.
With files, the first attachment still takes precedence for automatic canvas
previews. Explicit **Inspect** opens the reader. The Inspector and context
menu offer destination previews only while this preference is on. The browser
stores the choice for this origin (`locus-map.previewLinkedDiagrams` set to
`1`). With storage blocked the choice lasts for the current tab session.

The diagram floats over the parent map without a border, title or document toolbar.
The parent map stays in place. Click **×** or press Escape to close the preview.
If you [selected text](#copy-text-from-the-canvas-2026-12-30), the first
Escape clears that selection.

- Drag the thin top strip to move the window. With the strip focused, use the
  arrow keys to move it or Home to center it. If you drag the window off the
  canvas, **Return diagram** brings it back.
- Drag any edge or corner to resize the window. The drawing keeps its scale,
  so a smaller window can show just part of it.
- Drag inside the diagram to pan. Use **−** and **+** for five percentage
  points per step, or Ctrl or Cmd with the wheel to zoom. Click the percentage
  to fit the diagram to the current window. The preview is read-only.

If the selected element has an author’s note, **Note** opens a pale yellow
panel in the upper right. Pan or zoom the diagram while reading. The panel
stays in place and the text keeps its size. Click **Note** to hide it.
Each new preview starts with the note closed, independently of the Inspector
preference.

To reach other materials or sources, right-click the element in View or
choose **Options → Inspect**. Closing a preview opened from the Inspector
returns to the same place in the reader.

The preview uses the official read-only Excalidraw canvas. Same-file views
use current session drafts. Cross-document previews use a read-only
`GET /api/project/document` request without acquiring a write lock.

**Open full canvas** on an attachment opens it
full-screen in the same window (supporting View/Edit, Save through the outer
document session and file lock, child **Inspector**, internal multi-view child
traversal, and `SceneEditPrompt` provenance naming `canvasId`, `attachment`, and
`sourcePath`) while keeping the parent viewer suspended in place so its camera,
undo history, and selected card caption survive return. The
`←` button in the header returns to the parent without moving the drawing.
A [card link](#links-on-cards-2026-12-26) opens its target in the same tab. The destination can be a view
in this file or a view in another registered project document. Project
addresses, the sidebar and browser history track the active canvas. A project address with a node ID highlights the card and shows its name above the canvas.
**Inspect card** opens its details. The document title stays at the top throughout the visit.
The first visit [leaves room for the controls](#zoom-and-framing).
Opening, closing or resizing **Contents** keeps the drawing still.
Subsequent visits to the same project, document and view restore
manual pan and zoom and pan only as far as necessary to show the target. The browser tab retains the camera on reload when session storage is available.
A successful selection on a narrow phone closes **Contents**.
For a link to another page, the return arrow leads back to the source block. Hover over it to see the destination. See [link-addressed cards](LOCAL-DOCUMENT.md#address-a-named-card-through-a-link).
See [Open a project](LOCAL-DOCUMENT.md#open-a-project).

Expand Sources to see each linked `path:start–end` and its complete note visible once.
One repository/revision identity keeps those rows flat. When references span
several identities, visible rows gain one short heading per identity in
first-appearance order; later references to the same identity stay in that group.
One **Source details** disclosure for the whole block contains exact grouped
repository/revision identity, per-file hashes and recorded freshness metadata.
The plain-language freshness caveat appears once; unchanged source bytes never
imply semantic truth. Missing evidence remains explicit without exposing evidence
IDs. Text is rendered as plain React text and links use the contract's HTTPS guard.

Each card keeps its reading body focused on authored **Note**, assigned **Markdown** or reading documents, and **Sources** with evidence — showing each only when present and omitting auto-generated diagram metadata, neighboring connection lists, and related-link blocks. Selecting another item on the canvas while the Inspector is open records session-only inspection history so **Back** restores the preceding card, its scroll position, active material, disclosures, and focus without reframing the canvas or persisting camera state.

X closes details; Escape closes them while focus is inside the canvas stage.
Both clear inspection history and restore the original external opener. Mode,
model or scene replacement also clears history. An external application menu
owns Escape when it has focus. Repeated clicks reopen the same item. The keyboard
picker reaches every node/relation, the close button receives focus on a new
inspection, and closing restores prior focus. The popup is nonmodal, so it does
not trap Tab. On narrow screens the card opens within the viewer.

The selected element names the dialog for assistive technology. Its title stays on the canvas. An unlabeled relationship uses its endpoints in source-to-target order. **Sources** starts collapsed and reserves scrollbar space so expanding **Note** or **Sources** never reflows wrapped lines. By default, the Inspector fits standalone card notes tightly at a 440-pixel width without empty whitespace and expands longer documents up to the available canvas height at a 760-pixel reading width. The header carries **Save layout to library** as an icon button beside **Dock Inspector to right**, **Reading settings**, and **Close** for node cards in **View**. The gear opens **Reading settings** to adjust width (separately for floating standalone notes, floating documents, and the docked Inspector), fixed height (with **Fit height to content** to return to automatic height), and text zoom.
The canvas keeps its own zoom.

### Resizing the Inspector (2026-12-26)

Drag any edge or corner to resize the floating Inspector. The opposite edge or corner
stays fixed. To see more of a long document, drag the lower edge of the card
to the bottom of the viewer. Drag the same edge back up to reveal the canvas.
When **Dock Inspector to right** is active, drag the left edge or focus it
and use `ArrowLeft`, `ArrowRight`, `Home` or `End`. The **Width** slider in
**Reading settings** adjusts the same docked width. It ranges from 280 to
1280 pixels within the available space. The floating width stays unchanged.

Selecting, moving or resizing the card with a pointer leaves the header free
of a blue outline. Tab still shows which control has keyboard focus.

When you release the pointer, the browser saves the size. Document width,
standalone note width, docked width, height and text zoom persist independently
on the same viewer host in this browser profile, even if the port changes. With
cookies disabled, the fallback uses storage for the same host and port. With all
storage disabled, controls operate in memory while the Inspector is open.

The header's **Move** handle drags the card without moving or selecting the
diagram. Other buttons, links and selectable text cannot start a drag. Focus the
handle and use arrow keys to move by 16px, or hold Shift for 48px steps. Drag part
of the card beyond any edge to reveal the canvas beneath it. To hide the whole
card, release the pointer at the edge. **Return Inspector** appears on the visible
canvas as soon as the card extends beyond an edge. Click it or focus it and
press Enter to bring the same card back beside the selection. Its scroll
position, open sections and reading settings are preserved. Home on the handle
also returns the card. Window placement is remembered per diagram and mode
(standalone note vs document) in the current session, including when the
Inspector is closed and reopened, unless reopening would cover more than 35% of
the newly selected item and a clearer position is available. Switching items
within the same mode while a visible Inspector is open keeps it stationary;
switching between a standalone note and a document restores or places that
mode's window. Home and Return Inspector clear the active mode's remembered
position. Reloading the page starts a fresh session. Position and evidence
controls are local UI state.

The selected outline or arrow is drawn with a heavier stroke in its existing
color. Directly related shapes, lifelines and arrows get a lighter emphasis.
The viewer draws these strokes on its transient highlight layer using the
native element geometry. Native edits remain intact across view/edit/view transitions.

### Markdown outline

With a Markdown document open, choose **Show document outline** beside
**Back to previous details**. The left column follows the active document.
Choose the document title or a section heading to move focus there. A
document with just one heading has one entry. If the card has a note,
**Note** appears above a thin divider. Choose the title below it to skip
the note, or **Note** to return without changing its expanded state.

If text precedes the first heading, the file name or task title below
**Note** takes you to the beginning of that text. A document without a
note or headings has no outline control.

Use Tab to reach the outline, Up and Down to move between entries, Home or
End to reach the first or last entry, and Enter or Space to follow one.
Scrolling highlights the current section without moving keyboard focus.
**Hide document outline** restores the reading width. The selection stays
in the Inspector and is never saved to the map.

A card can open a material at a specific section. For example, if the
document has two headings named **Overview**, the target `overview-1` selects
the second one. The Inspector waits for the linked file to load. If the
section is missing, it reports that and keeps the document readable.
Choosing a different file opens its assigned section. **Back to previous details**
restores the previous file and reading position without repeating the jump.

## Directed path

On the diagram toolbar, open **Path** beside **Options** and choose **From**
and **To** from the current view's nodes. Opening the Inspector preserves the path.
Native selects and buttons support keyboard operation with visible focus. A
permanent polite live region announces the result. The stage panel lists
alternating nodes and relations, including kind when distinct from the label,
sequence message number and full condition text. Each changed path chooses the
least-overlapping top-left, top-right or bottom-right corner using current node
and badge bounds. Panning and zooming keep that corner. **Hide steps** collapses
the list and caveat; **Show steps** restores them. A cleared or replaced path
starts expanded. The panel scrolls within the stage, leaves the bottom-left
camera controls clear, and stays below the Inspector. Conditions and message
order are displayed, not checked.

`directedPath(indexes, startId, endId)` performs iterative breadth-first traversal
of outgoing edges only. It returns one shortest path with frozen node/edge arrays;
outgoing edges are visited in plain code-unit order of their IDs, which fixes the
first parent. `alternatives` reports multiple shortest
edge sequences, including parallel relations. No path, invalid endpoints and a
zero-relation path from a node to itself have distinct results.

Path shapes and arrows use a heavier transient canvas stroke and numbered node
badges; path arrow strokes and arrowheads omit their bound label boxes with a
small padding. Focus highlighting can coexist. Neither overlay changes the official
scene. Endpoints live only in React state; path actions emit no scene changes and
cannot enter save or export. **Clear path** or panel **Clear** removes the path and
focuses the canvas stage. Installing a model/scene (including a view change), a
replacement error, semantic drift, or switching View/Edit also clears the path.

## Documentation content and framing

The card uses an explicit relevance allowlist: `label`, `technical.type`,
`technical.technology`, `technical.responsibility`, `body`, actual relationships,
optional `technical.interface`, links/images, and evidence. The singular interface
field accepts prose or a list of prose entries explaining a genuine public contract
(accepted data, result, consequential failure behavior). Authoring owns whether a
contract is relevant; private function-name lists are not public documentation.
For unmarked legacy bodies, exact duplicate body/responsibility text appears once.
A body marked `bodyFormat: "commonmark-v1"` renders as CommonMark without legacy
pre-wrap, deduplication or trimming. Its significant spaces and soft/hard breaks
retain CommonMark meaning. Code fences are inert; raw HTML appears literally. Active links and images use
the existing HTTPS URL guard; refused images retain alt text, and Markdown images
do not automatically become portable bundle assets. The marker is not displayed as service
text and Markdown does not create canvas text. Missing fields are omitted.

Language, generator settings, presentation markers, arbitrary technical keys, raw
kind/category tokens, IDs, diagram/layout fields, generic inputs/outputs and Result
rows are not displayed. There is no `Object.entries(technical)` fallback. Current
claim status appears inside source disclosure, while Proposed and Unknown remain
visible exceptions. Directional Incoming/Outgoing sections name the neighboring
node and show the action with any explicit guard/order; links open canonical cards.

Source rows and their complete notes are visible; exact provenance and freshness
stay secondary in the single collapsed **Source details** block.
Missing/changed/unavailable source evidence is still summarized visibly. Every
pinned path/range, source link, revision, full file hash, checked identity,
freshness reason and evidence note remains available. Freshness labels use
“Source unchanged”, “Source changed”, “Source unavailable” or “Unknown”; a single
note separates byte identity from claim truth. Repository identity and its pinned
revision are shared once per group. Document sources retain their snapshot SHA-256
without adding a repository or revision. Sources from the same repository at
different revisions remain separate groups.

### Single vertical legend

Custom `draw-scene-v1` maps have no `ⓘ` button or generated key. Include any
needed key as ordinary text and samples in the authored scene. For other
profiles with nodes and a title, the circled `ⓘ` button beside the minimap opens
the model-backed reading guide and notation key. There are no separate guide
rows above or below the canvas. The popover opens above the controls with
one sample and label per vertical row, scrolls long lists within a bounded
height, closes on `Escape` (returning focus to `ⓘ`) or on a map/linked-view
switch, and preserves camera state, canvas size, and scene data. When a map
declares `page.legend.items`, the popover displays those authored rows in order
using each referenced node, relation, or area element's painted shape, fill,
stroke, and arrowhead; without an authored list, it shows the profile or bound
task conventions for the current view. Generated legend blocks from Draw
(`page.legend` roles and native guide `:key` elements) are suppressed on the
interactive canvas and minimap while preserving authored headers, descriptions,
ordinary notes, and round-trip edit/save/reopen of retained scenes.

The popover is part of the Viewer. For a standalone image, check the actual
export for a visible title, scope and key. [Static research exports](SCENE-ADAPTER.md#reading-guide-and-exports)
can add a separate guide. An ordinary screenshot or image export cannot rely on the popover.

Reader example: open a deployment map whose `page.legend.items` names a dashed
delivery boundary and an orange verified handoff arrow. The canvas and minimap
omit the painted legend block while keeping the title, question, areas, cards,
and arrows. Click `ⓘ` beside the minimap (expanded or collapsed) to read the
vertical key in authored order, press `Escape` to dismiss it and return focus to
`ⓘ`, then switch to a standard map or the Tasks canvas to inspect its own key
with the popover starting closed.

### Application-subset meaning

Application Process, Application Component and Data Object details identify the explicit notation separately from retained
technical metadata. Edge details show Flow, Access read/write, or the bounded directed Association; Access identifies its active owner and object,
status, original action/guard, and data-flow From/To. Access's metamodel source is its active owner,
not necessarily From. The visible/exported reading key explains the same relationship patterns.
Flow does not promise execution order. Selection, save, export and reopen use the ordinary viewer.

## Zoom and framing

The lower-left **Minimap** shows the current scene with a blue outline for the
visible area. The overview includes the entire camera window, including empty
canvas beyond the drawing. Zooming out past Fit shrinks the drawing inside that
window. Click a location to center the viewport there, or drag the
outline to pan. Focus the overview with Tab and use arrow keys to move half a
screen, Shift + arrow to move one screen, or Home to center the diagram.
The chevron in the upper-right corner collapses the minimap. Where a
[legend button](#single-vertical-legend) is present, it stays available beside the collapsed overview.
In View mode the camera controls form a translucent column in the upper-left
corner (below the native menu button on desktop): **Zoom in** above the zoom percentage and **Zoom out**, then
**Readable** and **Fit**. The column is nearly opaque at rest and fully opaque
on hover or keyboard focus. A map with a foldable reading tree adds **Collapse
all branches** at its top; it folds only nested branches, keeping the root and
its first level visible, and turns into **Expand all branches** while any branch
is folded. A single-level tree has no nested branch and shows no such button.
In Edit mode the minimap and these controls sit together in a strip below the
native editor, and the minimap starts collapsed.
Panning keeps the current scale, editing history and saved scene.

### Fold buttons

In a foldable reading tree, each branch card routes a short horizontal or vertical stem to a
shared outgoing port 18 scene units outside its edge, centred on the card's
middle, and smooth curves fan out from that port to its children. A round
chevron button sits centred on the port (or, in a preserved Draw scene whose
authored curves leave the card border directly without a port stem, on that
convergence point — including the bottom border of a two-sided root). The marker
is `clamp(20 × zoom, 14, 24)` pixels wide inside a 28-pixel click target. An
expanded branch points back at its card and a collapsed one points toward its
hidden children, with the hidden count when there is room. The accessible name
stays **Collapse** or **Expand** followed by the card label, and `aria-expanded`
reports the state.

Map uses the installed editor's public `exportToCanvas` and camera API.
Excalidraw added a native minimap to its source after the 0.18.1 package.
See the [upstream change](https://github.com/excalidraw/excalidraw/pull/12605).


Every model receives the same public camera controls:
`−`, synchronized zoom percentage, `+`, **Readable**, and **Fit**.

- On the first automatic fit of a map or drawing, the viewer subtracts six
  percentage points from the full fitted zoom. This leaves more room for the
  menu and minimap. **Fit** subtracts five points. For example, a full fit of
  61% opens at 55%. Choose **Fit** for 56% and press **+** once for 61%.
- Widen **Contents** to cover the left side of a map or drawing. Narrow or
  close it to reveal that area again. Visible objects keep their screen
  positions and zoom in **View** and **Edit**. Choose **Fit** to center
  the drawing in the space currently visible beside the sidebar.
- Repeated **Fit** and automatic framing on window resize start from the current canvas and
  drawing bounds. Each calculation centers the result. A supplied or saved
  manual camera takes precedence on opening. The zoom range is 10%–3000%.
  At the lower limit a large graph may still be cropped, and **+** adds a
  full five points from that limit.
- These margins apply to the main canvas, including a drawing opened in full.
  Floating previews, **Readable** and image export use their own framing.
- **Readable** (Aa) matches typical card text to a page name in **Contents**
  (13 CSS pixels). For example, a body size of 20 gives 65% zoom on both a
  laptop and a large monitor. Headings stay proportionally larger and captions
  smaller. The viewer centers a diagram that fits at this size. For a larger
  diagram, start at the upper left and pan to read the rest.
- The reference size is the upper median of the visible node descriptions
  (`responsibility`, `outcome`, `body`, `description`), falling back to node names.
  Custom Draw scenes have no text tiers. The viewer takes the upper median
  across non-space characters in mapped node text of at least 10.5 units.
  This gives a sentence more weight than a short number. Arrow labels and
  unrelated notes do not set the scale. With no eligible text, **Readable**
  uses the fitted zoom limited to 60%–100%.
- `−` and `+` step by 5 percentage points around the viewport centre. Wheel and
  pinch zoom stay native editor gestures; the percentage follows them.
- Both framings exclude the native guide. Camera choices are temporary and emit
  no scene change; see [reading guide and exports](SCENE-ADAPTER.md#reading-guide-and-exports)
  for persisted geometry and profile-specific guide rules.
- To debug a camera fault, use `tests/viewer/CAMERA.md` (source checkout only).

## Verification

The checks for this document and their limits are listed in `tests/README.md`
(source checkout only).

For Editorial and C4 card profiles, open `ⓘ` beside the minimap to see card fills, area boundaries and relationship strokes. Declared `page.legend.items` labels appear in authored order with their sampled treatments. Diagonal card hatching is shown separately from the relationship line.

## Local workspace navigation (2026-12-12)

The viewer keeps one header above the canvas. **Contents** opens the page
tree. Select a page directly or use browser history to revisit it. A card link
shows the selected name and **Inspect card** in the same header. Opening the
Inspector keeps the drawing in place. The outline comes before Back in the
Inspector.

In **Contents**, the project name and library folder stay above the tree.
The [selected file](LOCAL-DOCUMENT.md#find-a-page-and-its-files) stays below it.
When a page has both a source and a saved map, the source appears first.
Use **Show saved map** to switch files. Select the filename to copy the
relative path or choose **Copy full path** for the local file. In narrow windows, **Projects and library**
switches projects and **…** holds diagram options, path finding and file
actions. Escape returns focus to the menu button.

In View, press **Backspace** to return to the source of a link or leave an
embedded diagram. A direct child can return to its parent. Select the parent
in **Contents** when it is already visible. Otherwise the return arrow in
the header names the destination on hover or keyboard focus. Browser history
still follows the order in which you visited pages. Text entry and Edit
keep their normal Backspace behavior.

Open **Viewer settings** to check the running version. If the active
document records [build versions](BUNDLE-FORMAT.md#build-provenance), the
same panel identifies the Locus Map and Locus Draw versions that built it.
An embedded diagram has its own record. Older documents without a record
and native sketches show only the viewer version. Task diagrams show their
build information under **Options**.

To reuse a card, choose the **Save layout to library** icon in the Inspector header in **View**. Keeping this action in **View** rather than **Edit** separates saving a layout for another drawing from saving changes to this map.

### Open files in the preferred editor (2026-12-27)

The owner wants readers to use their usual editor across projects. **Viewer
settings → Open in** controls project, document, source, material and
configuration actions. For example, selecting PyCharm changes the source
button to **Open source in PyCharm**. The folder button still uses the
system file manager. [Choose an editor](VIEWER-LAUNCH.md#choose-an-editor)
covers detection and the local preference.

### Opening links in the workspace (2026-12-13)

The owner chose to keep project switching and local file controls available when a reader follows a link. The former one-project screen interrupted navigation and required a terminal command to open a file. A link now selects a destination in the receiving viewer. For example, follow a card link, switch to another configured library and use Back to return to the same card. The browser sends no write credentials from the link. The server still checks each requested file against its registered location before opening it.

### Links on cards (2026-12-26)

Hover over a folded corner or focus it with Tab to see the destination.
Click the corner or press Enter to follow the link. Click the body of the
card to [read its own explanation](#inspector-reading-order). Only the
marker follows the card link. This applies to links inside a document,
`[[links]]` and automatic links from `main`. For example, on **How Locus Map works**,
the corner of **System Architecture** opens the architecture map directly.

The owner chose a fold over the rectangle so existing drawings keep their
shape and saved layout. On a standard card the 24 × 24 px fold sits
at the top right. Its transparent 36 × 36 px button catches clicks just
outside the fold. The fold can move to the left if the right edge is off
screen. On a grid or a rotated card, a page icon keeps the border visible.

A bent left arrow marks a link back to the workspace's **Return to** map
and view. A link to a different named card keeps the ordinary link symbol.
The card always opens its authored destination. Use **Return to** in the
header to revisit the originating card even if the map has no link back.

## Editing a linked map (2026-12-12)

Keep one current page per revised diagram. The reader can bookmark it and
follow the same incoming links after a rebuild. Reserve visible drafts for
intentional alternatives. Keep **Contents** a simple page tree. Follow
a [card link](#links-on-cards-2026-12-26) on the canvas.
Use the return action to revisit the originating card. Keep those links out
of the sidebar so the page names stay together.

For example, follow a review card to a delivery map, move the package card
and open **Unsaved changes** at the top right. The connected arrows and captions
move with the card. To reuse its appearance in another drawing, return to
**View** and [save a blank template](VIEWER-LAUNCH.md#save-a-drawing).
If another build replaces the file, [open the current version](LOCAL-DOCUMENT.md#address-a-named-card-through-a-link)
from the warning after keeping a copy of any edits you want.
