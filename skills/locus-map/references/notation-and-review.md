# C4 and sequence diagrams

Choose the question, boundary and relationships before the source language. A JavaScript author and a PlantUML author
should tell the same story. For a read-only audit, compare the supplied view with its sources. Report each material
mismatch with evidence and a correction. Mark checks that need an unavailable image or interaction as untested.

## Choose the view

| Reader's question | Show |
| --- | --- |
| Who uses the system? | **System Context**. One software system, its human roles and directly connected systems. Leave protocols and implementation details for a closer view. |
| What runs or stores data? | **Container**. Within one system, show applications and data stores, their technologies and communication. Independent deployment is a clue. An owned database schema or file store can qualify too. |
| Who does the work inside one application? | **Component**. Open one container. Show its components, responsibilities, technologies, dependencies and direct neighbors. Leave other containers closed. |
| How is one component implemented? | **Code**. Only when useful, name the component and select the classes, functions, operations or tables that explain it. Prefer a focused, current code view over a permanent class inventory. |
| How do these parts collaborate? | **Dynamic**. Take one scenario and reuse participants from the static model. Number interactions on a collaboration diagram or use sequence notation. |

A request for a **sequence** calls for lifelines even when a numbered collaboration would fit. A class diagram alone
does not establish C4 Code scope. Use only the views the reader needs.

## Choose the source and marks

C4 allows different notations. Locus defaults to `c4-reference-v1` for standard C4 structure, with named boundaries,
recognizable people and cylinder stores. Use `draw-scene-v1` for custom compositions and ordinary sequences.
For Code and Dynamic, choose a supported composition within those profiles. Keep existing sources and requested
styles, including hand-drawn work. A profile cannot establish ownership.

- Use short printed participant names, dashed vertical lifelines and time down the page. Give each message one
  principal caption. Name the operation and object on calls and the value or status on returns. Loop self-calls back.
- In a new custom sequence, use solid calls with filled tips, dashed replies and solid lines with open tips for asynchronous sends.
  Label the difference. Some Draw templates use open tips throughout. Explain the actual marks in the key and
  distinguish sends in words. An open tip alone cannot establish asynchronous behavior.
- Show each guard at its fork and where each branch ends. Separate alternatives from genuinely parallel work.
  Keep order within each branch. Never turn independent actions into a single timeline by numbering them.
- For ordered calls and replies with shallow decision branches (`alt` / `else`, `opt`, `break`, `maxDepth <= 2`)
  and outer-margin notes, prefer declarative `profile: 'sequence-v1'` in `<topic>/<topic>.mjs` (documented in
  `docs/DIAGRAM-SOURCE.md`). It renders T-38 notation (`9px` contact dots, `6px` activity spans, dashed `return`
  arrows, compact `<= 32px` open arrowheads), opaque white label masks across intermediate lifelines, outer-margin
  notes clear of lifelines, and clickable per-message Inspector `details`, `materials`, and `sources`.
- For linear sequences without frames, `sequence.interaction` in Draw's `references/diagrams-js/type-sequence.md`
  beside `drawSkillPath` also remains available; check template limits and bind selectable parts explicitly.
- On canonical `family: "sequence"` views (research and chain routes), set optional `messageKind` (`"call"`,
  `"return"`, or `"async"`, defaulting to `"call"`) on `kind: "sequence"` relations to render T-38 contact dots,
  activity spans, dashed returns, and compact open arrowheads across `compact-b-scenario-candidate-v1`,
  `c4-reference-v1`, and `c4-2b`.

### Keep the PlantUML source

For Inspector notes on a sequence, C4 or class diagram, read `docs/PLANTUML-BINDINGS.md` under
`productRoot` from `doctor --json`. Keep the original page unchanged. In a trusted `<topic>/<topic>.mjs`
or plain companion `.json` (such as `.notes.json`, compatible with `locus-draw-puml html`), set `plantuml`
to the source path. Keep a topic-local original under `source/` so only the namesake module appears in
the library. For `participant "Order service" as orders`, attach the note to `objects.orders` (or a unique
dotted suffix for namespaced C4/class objects). In `messages` or `relations`, supply a mandatory stable string
`id` and match the sender, receiver and optional caption. Use `within` (bare enclosing labels or block headers
such as `'else declined'` / `['alt accepted', 'else declined']`) or 1-based `occurrence` when a call repeats.
Never select by autonumber or step number, and never use a step number as an edge `id`.

Build the companion file with `--source` and the configured `LOCUS_PUML_CLI`. If the converter is missing or
the target is ambiguous, report the blocker. Reopen the portable map without the converter and click each
intended target. For direct import of the legacy C4 subset, see `docs/PLANTUML-SOURCE.md`. The
`plantumlAvailable` flag reports readiness of that adapter only.

## Check the model against sources

When working with AI, prefer a model-based tool that preserves hierarchy and reuses elements and relationships.
Generate each view from the relevant subset and review the actual drawing. Separate prompts can repeat the same error.
For a series, [map local IDs to the shared model](library-and-series.md#plan-linked-views). A single map needs only local IDs.

Read a decisive exchange in the implementation, including the caller, handler, condition and return. Compare it
with the arrows, the adjacent view if supplied, and the selected text. Apply the same check to each changed claim.
For example, suppose Checkout asks Inventory to hold a book, receives a hold, calls Loans to issue it and publishes
the receipt after success.

- **Sender.** Checkout publishes. The receipt is data. Give Loans the send only if its implementation publishes.
- **Intermediary.** Inventory returns to Checkout, which calls Loans. A direct Inventory → Loans call skips Checkout.
  A data view can say “hold reaches Loans via Checkout” if the key explains indirect flow.
- **Outcome.** The Loans → Checkout reply explains the issued loan. A note describing only a failed write belongs
  on its guarded failure path. A later lost acknowledgement does not undo a confirmed write.

Record missing evidence or conflicting revisions. Correct the owning source and revisit dependent views and notes.
A successful build, a valid line range or a preserved binding cannot settle these questions. Ordinary drafts keep
`claims: "unverified"`. Use formal research only on explicit request.

## Check the delivery

Read the actual image at delivery size with Inspector closed. Use the following checks on each relevant view.

- **Diagram.** Can the reader see a title, identify the view type, locate its scope and find a key?
- **Elements.** Check each name, type, responsibility and applicable technology. Expand unfamiliar acronyms and abbreviations.
  Decode colors, shapes, icons, borders and differences in size. Say when size only accommodates text.
- **Relationships.** Check for missing links. Give each arrow one direction and a specific action with an object.
  Read it from tail to head. Name the protocol between containers where known, expand abbreviations and explain
  colors, arrowheads and line styles. Prefer “requests a hold over HTTPS” to “uses”. Mark unknown technologies.
- **Accessibility and export.** Repeat the check at reduced size and in grayscale. Reinforce color with text or
  shape. For `draw-scene-v1` there is no Viewer `ⓘ` button. Draw a compact key as scene text. For card profiles
  use the Viewer key. A popover cannot travel with a PNG. Ensure a standalone image visibly carries its title,
  scope, key and decisive guards. If needed, use a short `page.footer` on a card source or ordinary scene text
  in a custom drawing. For example, “Dashed boundary = system. Cylinder = data store. Arrow = request.”
  Check the resulting image again.
- **Series and interaction.** Check names, meanings, reading order, which parent each detail expands and the way back.
  Verify overview pages remain readable at initial Fit in a `1280×800` desktop window with `Contents` open (`996×718` canvas, `--overview` / `viewerFit`), while scrollable process or sequence detail maps stay legible at `100%` without being crushed onto one screen. Never deliver multi-tab HTML wrappers that zoom or crop regions of a single oversized diagram image; decompose dense overviews into linked child views or topics instead.
  On interactive maps, reopen and select the participant, arrow and caption. Check the Inspector note and citation against that
  exact operation and outcome. Recheck message order and branch membership after edits, even when Save succeeds.

Adapted for Locus Map from Simon Brown's [C4 model](https://c4model.com/) under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The examples, profiles and sequence defaults are local.
Sources for further reading include [common problems](https://c4model.com/introduction#common-diagramming-problems),
[AI](https://c4model.com/ai), [notation](https://c4model.com/diagrams/notation),
[review checklist](https://c4model.com/diagrams/checklist), [containers](https://c4model.com/abstractions/container),
[Code](https://c4model.com/diagrams/code) and [Dynamic](https://c4model.com/diagrams/dynamic).
