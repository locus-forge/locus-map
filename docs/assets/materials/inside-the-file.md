# One node in two places

Look for **Save the new layout** at the bottom left of this map. Its model ID is `save`. The file preserves both what that node means and how it looks.

| In the file | What to look for |
| --- | --- |
| `model.nodes` | The entry whose `id` is `save` carries its label, explanation and source references. |
| `model.edges` | The edge `moved` runs from `check` to `save`. Its condition says when the transition applies. |
| `chain.views` | The active view identifies the nodes and edges to display. |
| `scenes` | The card frame and its text have different drawing IDs. Their `customData.locusMap.semanticId` is `save`. The arrow and its caption share `moved`. |

## What survives a move

Moving the card changes its coordinates. The Inspector still finds the same explanation by ID. When a reader saves to a writable, current file, Map checks the edited scene against the original one and confirms the write by reading the result back. Reopening the file shows the saved position.

## What needs a new build

Renaming the mapped text would change the explanation. The save check rejects the change. To request it, the reader can send the proposed edit to the agent, who checks the source and rebuilds. If a saved layout differs from the last generated file, the rebuilt map remains a separate candidate for comparison.

The authoring module and the map file have different jobs. Rebuilding runs the module again. Opening the map restores the saved scene.
