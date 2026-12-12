---
title: "Open the primary document on selection"
type: adr
status: active
accepted: "2026-12-03"
updated: "2026-12-12T01:15:51Z"
source_commit: "afb3f7fad524"
description: "How a viewer selection opens its primary document and distinguishes it from an authored note"
---

# Open the primary document on selection

## Decision

Selecting a task or selecting a node or relationship in View opens its available primary document directly in the Inspector. The [Edit selection decision](../ADR-007-2026-12-05-native-edit-selection/ADR-007-2026-12-05-native-edit-selection.md) governs canvas editing. Render Markdown through its final section. Keep the raw source available for inspecting exact syntax and metadata.

For a local task, the original is its own `task.md`. Use the task title in the Inspector header and display an optional textual frontmatter `description` as plain text. For a diagram element, a short text field authored in PlantUML or JavaScript is an author's note. It can precede the primary document. When the reader needs a full explanation, assign a Markdown file to the element using its source format's supported route.

The first assigned file is primary. A packaged HTML report uses the existing static reader. A path-only HTML report can offer access to the bound original. Additional materials appear as tabs in assignment order. See [Inspector reading order](../../VIEWER.md#inspector-reading-order) and [reading-file assignment](../../DIAGRAM-SOURCE.md#package-reading-files-with-the-diagram).

## Card-specific sections (2026-12-12)

The owner clarified that a card should lead with the document that answers its
question. A shared guide may answer several questions far apart. Let the author
choose a section for each assignment so readers can start at the answer and
still read the entire document. For example, Review opens `guide.md#release-checks`
and Decision opens `guide.md#approval`. Both use the same file. A fresh tab
selection follows its own target. Back restores the reader's place.

## Reason

The project owner accepted this interaction after a task preview required a second action to reach its body. Readers select a card to read its source. Reading the source directly also avoids maintaining a second account in the diagram. Revisit the rule with the owner if a new primary format requires a different reading interaction.

## Acceptance example

Select a task with a short description, a Markdown list and a concluding section. Read the description and the entire formatted body in that Inspector by scrolling. Expanding the raw Markdown reveals the original frontmatter. Selecting another task opens that task's document.
