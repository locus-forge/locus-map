---
title: "Open the primary document on selection"
type: adr
status: active
accepted: "2026-12-03"
description: "How a viewer selection opens its primary document and distinguishes it from an authored note"
updated: "2026-12-28T10:02:13Z"
source_commit: "8634d0e5254a"
update_event: "user_request"
context: "changes=L files=17"
---

# Open the primary document on selection

## Decision

Selecting a task or selecting a node or relationship in View opens its available primary document directly. Text opens in the Inspector. See the [diagram clarification](#diagram-materials-2026-12-16) for canvas content. The [Edit selection decision](../ADR-007-2026-12-05-native-edit-selection/ADR-007-2026-12-05-native-edit-selection.md) governs canvas editing. Render Markdown through its final section.

For a local task, the original is its own `task.md`. Use the task title in the Inspector header and display an optional textual frontmatter `description` as plain text. For authored diagram elements, follow the [single text owner rule](#one-text-owner-per-element-and-unwrapped-note-cards-2026-12-27).

The first assigned file is primary unless a [linked card](#read-the-linked-card-first-2026-12-28) has a Markdown file, which takes priority in the Inspector. A packaged HTML report uses the existing static reader. A path-only HTML report can offer access to the bound original. The [header picker](#choose-files-by-path-2026-12-16) lists assigned materials in order. See [Inspector reading order](../../VIEWER.md#inspector-reading-order) and [reading-file assignment](../../DIAGRAM-SOURCE.md#package-reading-files-with-the-diagram).

## Card-specific sections (2026-12-12)

The owner clarified that a card should lead with the document that answers its
question. A shared guide may answer several questions far apart. Let the author
choose a section for each assignment so readers can start at the answer and
still read the entire document. For example, Review opens `guide.md#release-checks`
and Decision opens `guide.md#approval`. Both use the same file. Selecting
a different file follows its own target. Back restores the reader's place.

## Diagram materials (2026-12-16)

The owner kept the first assigned material as the default and moved diagram
previews out of the text reader. The previous reader header and document
controls reduced the space for the drawing. A diagram now opens on a
[floating canvas](../../VIEWER.md#floating-diagrams) with Close and an optional
collapsed Note. The element menu and explicit Inspect retain access to the
other materials, sources and full attachments. For linked cards, the
[2026-12-28 decision](#read-the-linked-card-first-2026-12-28) supersedes
automatic destination previews and changes which file opens first.

After trying the preview, the owner requested independent window and zoom
controls. Keep the borderless design and add a narrow drag area at the top.
Resizing an edge changes the visible area at the current zoom. The plus
and minus buttons change the drawing scale inside the same window. The
existing live canvas supports both actions without an extra image export.

Select Payment, open its note and zoom the diagram. The note stays at the
top right with the same text size. Close the preview to return to the order
map. If the author places a Markdown guide first, the same click opens the
guide instead.

## Read the linked card first (2026-12-28)

The owner wants a card to explain its role in the current drawing. The
[previous fallback](#diagram-materials-2026-12-16) opened a destination
over the author's note. A reader looking for the purpose of a service
could see another drawing and still have no explanation.

Selecting a linked card opens its own Inspector. Start with the first
assigned Markdown when available. Keep the other files in author order.
For example, the Orders card opens its processing note, with the retry
decision available as a supporting file. Only its [link marker](../../VIEWER.md#links-on-cards-2026-12-26)
navigates from the card. The reader can opt into [diagram previews](../../VIEWER.md#floating-diagrams)
in Viewer settings. This is a local choice and leaves the saved map unchanged.

## Choose files by path (2026-12-16)

The owner replaced the Inspector's file tabs and separate path row with one
path selector beside the title. Long file names made the tabs wrap above the
note. Readers also needed to see the folder to tell similar files apart.

Show the current path in the header. Open it to see every assigned path in a
vertical list over the document. For example, choose `experiments/results.md`
from a card that opens `docs/results.md`. The header, document and file actions
now refer to the experiment. The card's note and the assignment order stay
the same. A card with just one file shows it directly.

## Reading Markdown and sources (2026-12-19)

The owner retired the extra view of the Markdown source that previously
exposed exact syntax and metadata. Tasks, packaged files and linked files
now show one formatted document. The original files stay intact.

For example, open a card with a guide and two citations. After the last
section, expand **Sources · 2** to see the paths directly. The owner removed
the second count and the status line that appeared on every citation list.
Evidence and freshness warnings keep their own meaning.

## Redundant card-face Note suppression (2026-12-20)

On diagram card presentation profiles, omitting inline `details` compiles the
card face text (`technical.responsibility`) into `node.body`. When the element
also carries readable non-canvas documentation (a packaged Markdown file, a
packaged HTML report, or linked Markdown that the current binding can read),
repeating that card-face sentence as a `Note` blockquote above the document adds
no new information.

Suppress that fallback `Note` in both the Inspector and floating canvas preview
when all of the following hold: the selection is a node (never an edge), the
model uses a diagram card presentation profile, `bodyFormat` is absent, trimmed
`body` equals trimmed `technical.responsibility`, and at least one assigned
material is readable non-canvas documentation. Evaluating across all assigned
materials keeps the `Note` visibility invariant when switching files in the
header picker. When linked Markdown cannot be read offline or fails to load,
keep the fallback `Note` visible so the panel is never blank.

## One text owner per element and unwrapped note cards (2026-12-27)

Authoring both an inline `details` note and a primary Markdown file on the same
element created duplicate summaries and lost the note above the fold whenever an
anchored document scrolled straight to its target `#section`. Each semantic
element now keeps a single primary text owner: either an inline `details` note
(with no Markdown files in `materials`) or a primary Markdown document in
`materials[0]` without `details`, placing supporting specifications, ADRs, HTML
reports and child diagrams in `materials[1..n]`. Inline `details` remains valid
alongside attachments only when every attachment is non-Markdown (`canvas` or
HTML) so floating previews retain their **Note** toggle.

On note-only cards with no assigned materials, render the explanation directly
as unwrapped primary prose without a collapsible **Note** toggle or blockquote
bar. For saved bundles that carry both an authored note and reading materials,
show the collapsible **Note** callout on its soft stone surface only on the
primary material (see the [linked card rule](#read-the-linked-card-first-2026-12-28)),
omitting it on other materials while preserving offline and load-error
linked-Markdown fallback.

For multi-file cards, the sticky header path selector displays a tabular `1/N`
position badge and wraps onto a full-width second header row up to `840px`
container width so default `760px` floating cards keep full title space, paired
with an independently collapsible **Attached files · N** list (`MD`, `HTML`,
`MAP`) at the top of the reading body for one-click switching.

## Use the document heading in the outline (2026-12-27)

The owner chose a single jump to the opening heading. A generic start
entry above the same title duplicated the destination. Separate an
optional **Note** from the document with a thin rule.

For example, a file headed “Price forecast” shows just “Price forecast”
in the [outline](../../VIEWER.md#markdown-outline). With a note above the
file, choose “Price forecast” to skip it. Keep the beginning of an
untitled introduction reachable by file name or task title after a note.

## Distinguish standalone notes from documents (2026-12-28)

A task card on a project diagram showed a summary with the same title twice.
Its statement was only a citation, and the reader could not tell that the
summary was a note. The owner chose to open the corresponding Markdown
document whenever it answers the card's question. This includes task
statements on authored diagrams. Keep citations separate and use the canvas
label for the card name.

A standalone note now shows a yellow **Note** badge in the sticky header.
Keep the selected name available on hover and to assistive technology.
Preserve the authored text. A file, a task preview and a selection without
text keep their existing headers. See [Inspector reading order](../../VIEWER.md#inspector-reading-order).

## Keep Inspector actions beside the title (2026-12-28)

The owner chose a single line for the title and buttons. On a narrow note,
the extra **Path** controls pushed even the save and dock buttons below the
badge. Choose [path endpoints](../../VIEWER.md#directed-path) on the diagram
toolbar. Shrink a note to 280 pixels and its badge and actions still fit on
one line. A long title uses an ellipsis. When **Contents** leaves too little
space for the minimum width, group actions under **More Inspector actions**
so the title and **Close** stay visible. The [file picker](#choose-files-by-path-2026-12-16)
keeps its own space so readers can still distinguish files by folder.

## Compact width for standalone card notes (2026-12-31)

Opening a short card note at the `760 px` document width (or an even wider
saved document width) stretched a paragraph across one or two wide lines and
covered nearby map branches. Floating standalone card notes (an authored note
with no task preview or attached reading files, with or without citations) now
open at a compact `440 px` default width with automatic height fitting,
vertical scrolling for long notes, and their own saved width preference and
per-diagram floating placement separate from document cards.

Resizing a standalone note or adjusting **Width** in **Reading settings**
updates only the standalone-note width (`280`–`1280 px`), leaving the `760 px`
(or user-chosen) document width and docked width intact. Collapsing **Note** on
a document card never hides a standalone note's prose.

Reader example: on a wide canvas, open the **Confidence intervals** card whose
only text is *"Report the estimate with its lower and upper bounds. Include the
confidence level so readers can compare the result with the previous run."* It
opens at `440 px` with immediate prose, no scrollbar, and neighboring branches
still visible. Widen a Markdown document card to `1,100 px`, then narrow it to
`360 px`; opening **Confidence intervals** after either change produces the
same compact window and line breaks, and returning to the Markdown document
restores its `1,100 px` or `360 px` width.

## Component ADRs and architectural coverage (2027-01-01)

Mixing ADR Markdown files into generic element `materials` left readers with no
ADR status, supersession lineage, or architectural coverage summary and mingled
governance decisions with ordinary guides in the header path picker. Components
can now declare optional architectural `coverage` and typed governing `adrs`
(`proposed`, `accepted`, `superseded`, `deprecated`, with optional
`supersededBy`, `summary`, `covers`, `sourcePath`, and compiled Markdown
`fileId` / `fragment`) either inline on nodes or at library level through
`[[adrs]]` in `.locus-map/locus-map.toml`.

Packaged ADR Markdown files live in `model.reading.files` without entering
`model.reading.items`, keeping them separate from `MaterialPathPicker`,
**Attached files · N**, and `settings.toml` `inspector.mode` warnings while
sharing bundle Markdown limits, image assets, view projection, and local editor
actions. Clicking a governed component opens the Inspector in document-width
mode with a quiet `ADR · N` header badge (leaving C4 canvas faces unchanged) and
an expanded collapsible **Decisions · N** section (**Architectural coverage**
when only `coverage` is set) between the primary note/document and **Sources**.
Each ADR row offers **Read ADR** / **Hide ADR** inline CommonMark viewing
(offline-portable when packaged) alongside **Copy path**, **Reveal**, and editor
actions. Ungoverned nodes and relationships render zero extra DOM nodes and keep
their exact `440 px` standalone-note and auto-fit behavior.

## Reason

The project owner accepted this interaction after a task preview required a second action to reach its body. Readers select a card to read its source. Reading the source directly also avoids maintaining a second account in the diagram. Revisit the rule with the owner if a new primary format requires a different reading interaction.

## Acceptance example

Select a task with a short description, a Markdown list and a concluding section. Read the description and the entire formatted body by scrolling. The Inspector shows no second copy of the task. Selecting another task opens that task's document.
