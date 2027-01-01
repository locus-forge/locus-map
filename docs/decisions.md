---
title: "Accepted viewer design decisions"
type: index
status: active
description: "Decision records and reading contracts for Locus Map viewer design"
updated: "2026-12-30T21:36:35Z"
source_commit: "e8f75c0f3686"
update_event: "user_request"
context: "changes=M files=8"
---

# Accepted viewer design decisions

| ID | Accepted | Milestone | Status | Title | Record |
| --- | --- | --- | --- | --- | --- |
| ADR-001 | 2026-12-03 | — | active | Open the primary document on selection | [Decision and rationale](adr/ADR-001-2026-12-03-inspector-original-document-first/ADR-001-2026-12-03-inspector-original-document-first.md) |
| ADR-002 | 2026-12-03 | — | superseded | Select canvas projects from one user registry | [Decision and rationale](adr/ADR-002-2026-12-03-project-selector/ADR-002-2026-12-03-project-selector.md) |
| ADR-003 | 2026-12-03 | — | active | Author task maps with the same primitives as other maps | [Decision and rationale](adr/ADR-003-2026-12-03-project-authored-task-maps/ADR-003-2026-12-03-project-authored-task-maps.md) |
| ADR-004 | 2026-12-03 | — | active | Build and open task maps as ordinary Locus Map documents | [Decision and rationale](adr/ADR-004-2026-12-03-shared-map-build-and-open/ADR-004-2026-12-03-shared-map-build-and-open.md) |
| ADR-005 | 2026-12-04 | — | active | Open named libraries and save native drawings | [Decision and rationale](adr/ADR-005-2026-12-04-named-libraries/ADR-005-2026-12-04-named-libraries.md) |
| ADR-006 | 2026-12-05 | — | active | Keep one stable header above the canvas | [Decision and rationale](adr/ADR-006-2026-12-05-workspace-navigation-rows/ADR-006-2026-12-05-workspace-navigation-rows.md) |
| ADR-007 | 2026-12-05 | — | active | Keep canvas selection native in Edit | [Decision and rationale](adr/ADR-007-2026-12-05-native-edit-selection/ADR-007-2026-12-05-native-edit-selection.md) |
| ADR-008 | 2026-12-10 | — | active | Admit custom Draw Scene sources as first-class interactive maps | [Decision and rationale](adr/ADR-008-2026-12-10-draw-scene-interactive-maps/ADR-008-2026-12-10-draw-scene-interactive-maps.md) |

The [2026-12-26 draft promotion clarification](adr/ADR-008-2026-12-10-draw-scene-interactive-maps/ADR-008-2026-12-10-draw-scene-interactive-maps.md#draft-variants-in-the-main-skill-2026-12-26)
folds draft exploration into the main Map skill and promotes approved `drafts/<variant>/<variant>.mjs` scenes directly into `<topic>/<topic>.mjs` and `<topic>/<topic>.locus-map.json`.

The [viewer reading decision](adr/ADR-008-2026-12-10-draw-scene-interactive-maps/ADR-008-2026-12-10-draw-scene-interactive-maps.md#match-body-text-to-contents-2026-12-28)
sets the **Readable** scale from body text so that extra space cannot enlarge a small map.

The [interactive reading decision](adr/ADR-008-2026-12-10-draw-scene-interactive-maps/ADR-008-2026-12-10-draw-scene-interactive-maps.md#interactive-reading-scale-2026-12-22)
separates a whole-map overview from the scale used to check process labels.

The [sequence marker decision](adr/ADR-008-2026-12-10-draw-scene-interactive-maps/ADR-008-2026-12-10-draw-scene-interactive-maps.md#sequence-markers-2026-12-19)
keeps single events, activity spans and message targets distinct in new custom scenes.

The [2026-12-12 clarification](adr/ADR-001-2026-12-03-inspector-original-document-first/ADR-001-2026-12-03-inspector-original-document-first.md#card-specific-sections-2026-12-12) explains how two cards can open different sections of one primary document.

When the owner accepts a lasting change to a viewer interaction, record the decision, reason and reader example in a dated ADR under `docs/adr/` (or in `VIEWER.md` while new `docs/adr/` entries stay local). Add it to this ledger and update the affected viewer or authoring contract. Link any superseded decision to its replacement.

The [2026-12-28 linked card decision](adr/ADR-001-2026-12-03-inspector-original-document-first/ADR-001-2026-12-03-inspector-original-document-first.md#read-the-linked-card-first-2026-12-28)
supersedes the destination fallback. The card opens its text, and its corner opens the diagram.

The [2026-12-16 clarification](adr/ADR-001-2026-12-03-inspector-original-document-first/ADR-001-2026-12-03-inspector-original-document-first.md#diagram-materials-2026-12-16)
covers unlinked elements whose first material opens on a [floating canvas](VIEWER.md#floating-diagrams).
The window moves and resizes independently of the diagram zoom.

The [Inspector file picker](adr/ADR-001-2026-12-03-inspector-original-document-first/ADR-001-2026-12-03-inspector-original-document-first.md#choose-files-by-path-2026-12-16)
replaces wrapping file tabs and a separate path row. The header identifies
the active file by its path and lets the reader choose another file.

The [Markdown and sources decision](adr/ADR-001-2026-12-03-inspector-original-document-first/ADR-001-2026-12-03-inspector-original-document-first.md#reading-markdown-and-sources-2026-12-19)
keeps one formatted document and lists citations directly under **Sources**.

On 2026-12-16 the owner chose [different margins for initial framing and Fit](VIEWER.md#zoom-and-framing)
to reduce overlap with the menu and minimap. One zoom step after Fit
recovers the full fitted scale unless the lower zoom limit intervenes.

The [project menu](adr/ADR-006-2026-12-05-workspace-navigation-rows/ADR-006-2026-12-05-workspace-navigation-rows.md#align-the-project-menu-with-contents-2026-12-27)
follows the width of Contents. The [document outline](adr/ADR-001-2026-12-03-inspector-original-document-first/ADR-001-2026-12-03-inspector-original-document-first.md#use-the-document-heading-in-the-outline-2026-12-27)
uses the opening heading and separates an optional note.

The [single header decision](adr/ADR-006-2026-12-05-workspace-navigation-rows/ADR-006-2026-12-05-workspace-navigation-rows.md#one-workspace-header-2026-12-27)
keeps the drawing area stable when readers open a card link, inspect a file
path or check the document's build versions.

The [Contents folder decision](adr/ADR-006-2026-12-05-workspace-navigation-rows/ADR-006-2026-12-05-workspace-navigation-rows.md#show-the-library-root-and-topic-folders-2026-12-28) pins the library root and selected filename around a tree that follows folders on disk.

The [Contents hierarchy decision](adr/ADR-006-2026-12-05-workspace-navigation-rows/ADR-006-2026-12-05-workspace-navigation-rows.md#open-a-page-or-fold-its-branch-2026-12-18) keeps parent pages navigable and the fold control visible beside a truncated title.

The [Contents sizing decision](adr/ADR-006-2026-12-05-workspace-navigation-rows/ADR-006-2026-12-05-workspace-navigation-rows.md#keep-the-drawing-still-under-contents-2026-12-16)
replaces automatic fitting on sidebar changes. The drawing stays at the same
screen position and zoom while the left side is covered or revealed.

For the interactive notation key, [single vertical legend](VIEWER.md#single-vertical-legend) replaces the standalone top/bottom guide rows and suppresses generated canvas legends behind the circled `ⓘ` control beside the minimap. For the task canvas, [project Tasks](VIEWER-LAUNCH.md#open-a-projects-local-tasks) defines the vertical reading order, navigation index and relationship key in the legend popover. The [default connector shape](DIAGRAM-SOURCE.md#default-connector-shape) applies to generated diagrams.

The [local topic build decision](VIEWER.md#local-topic-builds) covers explicit map builds and script runs from unbuilt pages, including drafts, in a registered, writable operator session. Browsing remains passive.

The [library warnings decision](adr/ADR-006-2026-12-05-workspace-navigation-rows/ADR-006-2026-12-05-workspace-navigation-rows.md#inspect-library-warnings-in-the-header-2026-12-19)
keeps the page tree clear and puts file and configuration problems beside **View**.

The [fixed-row status rule](adr/ADR-006-2026-12-05-workspace-navigation-rows/ADR-006-2026-12-05-workspace-navigation-rows.md#status-beside-the-affected-control-2026-12-16) keeps transient feedback beside its control so edits do not move the map or Contents.

The [draft sharing decision](adr/ADR-006-2026-12-05-workspace-navigation-rows/ADR-006-2026-12-05-workspace-navigation-rows.md#share-a-draft-from-its-status-2026-12-18)
moves the prompt into **Unsaved changes** and places **Discard** beside it.
The [copied card example](adr/ADR-006-2026-12-05-workspace-navigation-rows/ADR-006-2026-12-05-workspace-navigation-rows.md#explain-copied-cards-and-share-the-image-separately-2026-12-27)
explains the shared identity, arrow bindings and separate **Copy PNG** action.

The [workspace home link](adr/ADR-006-2026-12-05-workspace-navigation-rows/ADR-006-2026-12-05-workspace-navigation-rows.md#return-home-after-a-restart-2026-12-16) lets readers leave an expired project address from the top row.

[Local workspace navigation](VIEWER.md#local-workspace-navigation-2026-12-12) covers the page tree, active file actions, full canvas, Inspector navigation order, workspace access and saving a card layout. The [2026-12-13 clarification](VIEWER.md#opening-links-in-the-workspace-2026-12-13) extends the top row and file controls to ordinary links. [Open files in the preferred editor](VIEWER.md#open-files-in-the-preferred-editor-2026-12-27) applies one editor choice across local file actions.

[Resizing the Inspector](VIEWER.md#resizing-the-inspector-2026-12-26) lets readers extend long documents to the bottom of the viewer and adjust the left edge of a right-docked Inspector. Pointer gestures leave the header clear while keyboard focus stays visible.

[Links on cards](VIEWER.md#links-on-cards-2026-12-26) records how a folded corner opens a linked map while the card body opens the source explanation by default.

[Copy text from the canvas](VIEWER.md#copy-text-from-the-canvas-2026-12-30)
keeps quick clicks and panning available across the card. A 300 ms pause
over letters gives the next press to text selection. Readers can copy a
label without opening the Inspector or delaying every click.

On 2026-12-31, the owner extended [canvas selection](VIEWER.md#copy-text-from-the-canvas-2026-12-30)
across separate text elements. Readers see consecutive paragraphs as a
single passage. One drag can now span those paragraphs and copy them as
plain text with a blank line between blocks.

[Editing a linked map](VIEWER.md#editing-a-linked-map-2026-12-12) records the stable page address, navigation context, native connections, edit handoff and template boundary.

[Redundant card-face Note suppression](adr/ADR-001-2026-12-03-inspector-original-document-first/ADR-001-2026-12-03-inspector-original-document-first.md#redundant-card-face-note-suppression-2026-12-20) hides fallback card-face `Note` text above readable non-canvas documentation while keeping it invariant across material switches and restoring it when linked Markdown is unavailable.

[Distinguish standalone notes from documents](adr/ADR-001-2026-12-03-inspector-original-document-first/ADR-001-2026-12-03-inspector-original-document-first.md#distinguish-standalone-notes-from-documents-2026-12-28) gives an existing task statement priority and identifies standalone notes with a yellow **Note** badge.

[Keep Inspector actions beside the title](adr/ADR-001-2026-12-03-inspector-original-document-first/ADR-001-2026-12-03-inspector-original-document-first.md#keep-inspector-actions-beside-the-title-2026-12-28) keeps a narrow note on one header line and leaves path selection on the diagram toolbar.

[Compact width for standalone card notes](adr/ADR-001-2026-12-03-inspector-original-document-first/ADR-001-2026-12-03-inspector-original-document-first.md#compact-width-for-standalone-card-notes-2026-12-31) opens floating standalone notes at a `440 px` auto-height default with their own saved width and per-diagram placement separate from `760 px` document cards.

[Component ADRs and architectural coverage](adr/ADR-001-2026-12-03-inspector-original-document-first/ADR-001-2026-12-03-inspector-original-document-first.md#component-adrs-and-architectural-coverage-2027-01-01) adds first-class node `coverage` and typed `adrs` (inline or via `.locus-map/locus-map.toml` `[[adrs]]`) rendered in a conditional **Decisions** section in the Inspector without cluttering ungoverned cards or C4 canvas faces.

[One text owner per element and unwrapped note cards](adr/ADR-001-2026-12-03-inspector-original-document-first/ADR-001-2026-12-03-inspector-original-document-first.md#one-text-owner-per-element-and-unwrapped-note-cards-2026-12-27) separates inline note cards from Markdown-backed document cards, renders note-only cards directly as unwrapped prose, scopes legacy `Note` callouts to the primary material, and pairs the sticky header `1/N` path picker with a collapsible **Attached files · N** list.

[Source profile policy](DIAGRAM-SOURCE.md#retired-source-profiles) limits new Editorial builds to the current version. Saved documents keep their profile. [Composition and named styles](adr/ADR-008-2026-12-10-draw-scene-interactive-maps/ADR-008-2026-12-10-draw-scene-interactive-maps.md#composition-and-named-styles) puts the reader’s question first.
