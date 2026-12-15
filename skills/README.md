# Choose a Locus Map skill

Start with the result the user wants. A request to revise a map uses the same entry point as a request to draw it.

| User request | Start here | What it delivers |
| --- | --- | --- |
| “Show how checkout works.” “Visualize this ML experiment with charts and notes.” “Fix the unreadable return arrow on this map.” | [locus-map](locus-map/SKILL.md) | The main coordinator chooses a fitting visual structure (Draw visual board/chart, connected semantic map, or architecture view), builds or revises it in Locus Map, and owns feedback and project drawing preferences. |
| “I'm not sure how to lay out this experiment — show me 3 visual drafts first.” | [locus-map-draft](locus-map-draft/SKILL.md) | Formalizes an open-ended request, builds annotated dummy templates (1–4 per diagram, or an explicit count) (`.mjs`, `.puml`, or `.map.json`) for early component feedback in Locus Map, and hands the chosen visual reference off to authoring or research. |
| “How do I link this card to a second map?” “Which file owns a foldable tree?” | [locus-map-primitives](locus-map-primitives/SKILL.md) | A reference for canvas operations, files, links and runnable examples. An author can consult it during a map revision. |
| “Verify who owns each component before drawing it.” | [locus-map-research](locus-map-research/SKILL.md) | A source-backed, independently reviewed research packet for the author. Use it for verified claims, component, sequence or decision families and the supported ArchiMate subset. The coordinator still owns delivery. |

For example, a request to **add a link** starts in Map. The primitives skill explains how to address the
destination. If the user disputes which component the link should lead to, the author checks the sources;
a research map returns to its evidence and review steps. Draw supplies the source language and geometry for the chosen route.

For an existing map, follow [Revise a diagram from feedback](locus-map/references/01-context/revise.md). A map named
`checkout.locus-map.json` keeps its own remarks in `checkout.feedback.md` beside it. Preferences that the
user wants to reuse across this project's maps belong in `.locus-map/preferences.md`.
