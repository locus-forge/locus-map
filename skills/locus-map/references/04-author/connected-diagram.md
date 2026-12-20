# Turn one question into one connected canvas

## Technical architecture maps

Give a top-level or standalone page a title that identifies the system, view and subject in **Contents** and on the canvas,
such as **Library · C4 · Lending API components**.
When a page is nested under a parent in **Contents** that already names that system, do not repeat the system prefix in **Contents**:
name the view and subject directly (for example, **C4 · Lending storage** or **Loan request sequence** under **Library · C4 · Lending API components**).
Keep a system prefix on a child page only when that child covers a different system.
If a nested canvas must stand alone (such as an exported image or direct link), keep the full system name in the diagram's `title` and set the concise unprefixed label in the child's `[topics."..."].title` entry in `locus-map.toml`.
Keep “Who can record a loan?” in the working question (`question` or `LM_Question`).
For a source map, set the root `title`. Card profiles display it. In a custom `draw-scene-v1` scene,
draw the same title yourself.

For C4 choose the level that shows the relevant boundary. Trace actual modules, interfaces and contracts
against [their owners](grounding.md). Show who owns each data set. Label a call from caller to callee
with the operation and known protocol. For data flow, name the payload and point from producer to consumer.
In the [lending example](../../assets/examples/README.md#check-a-c4-view-with-two-callers),
the API reads the catalog export. The access arrow points to the file even though the IDs travel back to the API.

For technical C4 cards, use `skills/locus-map-primitives/references/card-presentation.md` at the Map product root.
Apply the same content check when you draw the card yourself. Compare the type, searchable name,
confirmed technology and responsibility with the implementation before placing the card.

### Place the graph before aligning it

Sketch the relationships first. C4 does not require equal columns, cards or a single screen.
As a starting point, try the initiator above the central system or application boundary,
external dependencies such as providers to one side (often left), and external
consumers on the other. Try stores, files, exports, databases and logs below, including read-only inputs.
Place a third-party library beside its caller, inside the runtime boundary when it runs in process.
Keep owned code and state inside their actual boundary. Depart from this arrangement when another position
reduces crossings or makes a long return clearer. Never change ownership or reverse an arrow to fit a position.

Use alignment where it helps. A grid works well for a matrix. For a graph, try free placement or use
a finer guide for local adjustments. Dividing each step of a 4×4 sketch into four gives a 16×16 guide.
For example, a 160-unit step becomes 40 units. This changes how precisely you can move objects.
To make more space, extend the canvas and leave steps free between nodes.
The [lending source](../../assets/examples/library-c4.puml) uses `LM_Position` to keep the export clear
of the boundary. Draw's `LM_Cell` rows and columns depend on card sizes. More cells do not create a
uniform coordinate scale. In a Draw JS scene, choose coordinates directly. Skip the guide if it distorts the graph.
Use the Pi row and side limits in `docs/C4-AUTO-LAYOUT.md` only for the corresponding placement hints.

For a wide map, try viewing roughly five adjacent cards at desktop reading scale. Use this to spot oversized cards, never as a column count.
Check the [wide scene](../../assets/examples/README.md#check-a-wide-c4-scene) for an example.
Allow room for later edits. Let the canvas grow and [check it by panning](../05-check/checks.md)
at reading scale. Never shrink fonts to pass Fit. Respect an explicit single canvas, slide or print size.
In a library, use [page hierarchy](../01-context/folder.md#choose-how-to-nest-pages) for Contents
and `[[links]]` for [navigation](connected-diagram.md#choose-what-a-card-opens) from a node or arrow.
Link a container to its components, a component to a process, or a call to its message sequence.
Preserve identities across pages. A research run still produces one view with no links.
Keep a short explanation and the [exact source](connected-diagram.md#decide-what-belongs-in-inspector) on the node or arrow
it explains. Link to the original section instead of copying a whole document into the note.

## Events and processes

For an event or process explanation, start from a real event: who calls the entry point, what data crosses the next boundary, which condition changes the path, and where the result is stored or returned. Record the source for each action and relation. Keep the direction and verb of the real handoff. Place inputs and supporting cards next to their actual consumer. If a card has no supported connection, check the source or explain the gap; an invented arrow would change the answer.

A child workflow should make sense on direct entry. Show what led to this branch
on the parent, who chose it and what reaches the caller. Give each independent
trigger its own origin. A manual start and a timer may both launch a job.

**Optional input or trigger?** Remove the input mentally. If the same invocation
still starts, show who supplies the value and where it takes effect. For example,
an author can put a placement comment in a PlantUML file. Both versions go
through layout. Only the version with the comment moves a shape afterwards.
An arrow from the comment straight to the move can suggest a path around layout.

For example, `skills/locus-map-primitives/assets/batch/README.md` follows a batch through validation to storage.
The outgoing label gives the selection rule. The example rows and the result belong in the Inspector.

## Choose what a card opens

For each authored ↘ complete “This node opens …, where the reader learns …”. A leaf can open its own detailed analysis. A clear note, protocol or report may already explain it. An intermediate node can open a fuller account of its own subject. When an overview with drill-down is appropriate, a summary of seven checks can show two examples and open a canvas with all seven. If all seven or their adjacency are requested on one canvas, keep them there; a link does not replace that requirement.

On a child canvas use one authored return, on a context card at the start of the requested reading order that explains where the branch came from. Name the parent and what the reader regains there. Four input cards that feed four experiments keep their ordinary arrows to the experiments. Putting ↘ on each just to return to different anchors in the same overview promises a detail the reader never receives. Test both an arrival from the overview and a fresh direct entry. Check the fixed parent link and the viewer's **Return to** independently.

## Decide what belongs in Inspector

For an interactive explanation, cover every semantic node and arrow unless the reader asks for a narrower scope.
Keep the action, direction and any decisive condition visible with Inspector closed.

- **Node.** Name the participant, step or decision. On selection, explain its responsibility and one useful detail, such as what it checks or changes.
- **Arrow.** Label the handoff. On selection, explain who passes what to whom, when and with what effect. For a command, show the invocation, expected reply and a failure the caller can recognize.
- **Evidence.** Give the reader a way to check each explanation. Keep `details` concise and attach the precise original document or source range at the owning element. If evidence is missing, state the gap. Never invent a source or pad a note by repeating the label.

In the batch example, select “submits rows” to learn why duplicates reach validation. Select “sends first dated row per ID” to compare the accepted rows.
A visual-only sketch needs no Inspector content. On research maps, establish the notes and evidence before approval and preserve the accepted projection.

Check `locus-map settings --json` and follow [inspector descriptions](inspector-descriptions.md) for the four-point existing-doc relevance gate, organized `<topic>/materials/` files (`materials/edges/`, `materials/README.md`, semantic `#heading` grouping), executive-summary bullets, and the optional closing `## Related documentation` table. See `skills/locus-map-primitives/references/reading-files.md` for supported fields, original-file access and current reader behavior.
