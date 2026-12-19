# Turn one question into one connected canvas

For an event or process explanation, start from a real event: who calls the entry point, what data crosses the next boundary, which condition changes the path, and where the result is stored or returned. Record the source for each action and relation. Keep the direction and verb of the real handoff. For a structural C4 architecture map, follow [role-based spatial zoning](diagram-plan.md#1-classical-c4-role-based-spatial-zoning-no-forced-grids) (actors at top, internal components arranged by topology inside the dashed boundary, external libraries and consumers on the sides near their partners, and both input and output persistent stores in the bottom persistence layer). For a linear workflow or process, place inputs and supporting cards next to their actual consumer. If a card has no supported connection, check the source or explain the gap; an invented arrow would change the answer.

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

- **Node.** Name the participant, step or decision with its concrete technical identity (real package, module, namespace, CLI/entrypoint, format or contract in the technology/subtitle slot, plus a concise responsibility). On selection, explain its responsibility, behavioral limits, invariants and owned contract.
- **Arrow.** Label the handoff with a concrete **action + object** (such as `Reads export v3`, `Calls score()`, `Publishes package v6` — never vague `Uses` or `Data`). On selection, explain who passes what to whom, when, under what guard and with what effect. For a command, show the invocation, expected reply and a failure the caller can recognize.
- **Evidence.** Give the reader a way to check each explanation. Cite the relevant source (`path` or `path:lines`) and attach primary `materials` where helpful. If evidence is missing, state the gap. Never invent a source or pad a note by repeating the label.

In the batch example, select “submits rows” to learn why duplicates reach validation. Select “sends first dated row per ID” to compare the accepted rows.
A visual-only sketch needs no Inspector content. On research maps, establish the notes and evidence before approval and preserve the accepted projection.

Use an existing complete Markdown or HTML document for the primary reading material, and cite additional evidence in Sources. If further explanation is needed and no document exists, create one in a topic directory. See `skills/locus-map-primitives/references/reading-files.md` for supported fields, original-file access and current reader behavior.
