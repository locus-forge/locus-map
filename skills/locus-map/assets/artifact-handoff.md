# Short Map handoff

Keep one `handoff.md` in `<target-project>/.locus-map/<diagram>/artifacts/`. It retains
continuation context, not another source or acceptance record. The shared
reader contract is `docs/DIAGRAM-COMMUNICATION.md` relative to the Map checkout.

```text
Request (verbatim):
reader-question:
audience:
outputLanguage:
Orientation notes:        high-level sources consulted, likely boundaries and open questions
Working prompt:           concrete reader task, scope and proposed form, distinct from the verbatim request
Full outline:             expanded items and subitems, outputs, alternatives, dependencies, parallel work, gaps and exclusions per page
Series (lead page only):  page and handoff | reader task | shared inputs | links | owner
Must show:                named content and spatial requirements (including sketch) -> where/how preserved;
                          or deviation, and who agreed to it
View choice:              purpose, output format, file type and composition (including shared identities across views)
                          target size, allowed actions, unit, spatial meaning, family, route and profile per view, reason and relevant alternatives
                          for calls or branches, the question to check, sufficient evidence and what would change the choice
Component checkpoint:     pending | approved form, direction, fields and grouping | skipped with reason | n/a (Pi)
Sketch comparison:        sketch field → populated field, repeating unit, connections and parallel tracks. Record agreed changes.
Diagram plan:             expand Full outline here or link the existing plan. Identify what belongs on the canvas, in Inspector and in linked pages.
Plan review:              checker, sources, readiness or correction needed. For research link the R6 projection and R7 result.
Orientation:              requested reading order and axes; otherwise TB for a directed flow; reason
Main path and roles:      ordered IDs; entry, steps, result, helpers, records (also in facts.md);
                          or none — <reason>; reading order: <IDs/groups> for a structure without one flow, independent series or intentional non-straight order
Source repository and revision:
Current route:            Draw source draft | accepted Map research route
Draw skill:               resolved file URL and installed package version, for local use only
Current source:           namesake .mjs, .puml (stub in artifacts/), admitted .map.json or the research .mjs
Current document:         artifacts/builds/<n> — the build delivered at the root. Keep it unchanged for an unpublished candidate.
Latest build:             artifacts/builds/<n>/ and root copy status. Record actual Map, resolved Draw, Node, loaded skill and view profiles for this build or unknown.
                          Keep provenance for the delivered build when a later candidate exists. Keep file format and viewer versions distinct.
                          Record check.json result, Fit, image and interaction verdicts separately. Include readable leaves / all requested leaves when relevant.
Evidence/review:           artifacts/facts.md; accepted research packet/review when applicable
Coverage check:           full outline item → final location or unresolved gap. Recompose to recover omitted detail.
Open problems:             observed issue and affected IDs
Unknowns kept visible:
Claims:                   unverified | accepted research evidence: <link>
Open/edit/save/reopen:     actual result, or not checked
Reader understanding:     first answers and separate assessment, or untested
- Reopen: `locus-map view DIAGRAM_NAME` (or `npx @locus-forge/locus-map view DIAGRAM_NAME`) from the target project root when delivered under `.locus-map/`; for custom destinations outside `.locus-map/`, record the working directory and delivered file path (`locus-map view DELIVERED_FILE`). For an unpublished Map checkout, record `node <checkout>/scripts/locus-map.mjs view ...` with the same target.
Next action:
```

For [a series](../references/01-context/series.md), keep the common outline once. Record page-specific choices and build results on the page.
For [source plan review](../references/04-author/diagram-plan.md), reuse the outline, view choice and evidence. A layout-only correction needs only the changed decision.

Keep user remarks in the [diagram’s feedback file](../references/01-context/revise.md).

`Must show` stays empty when the request names nothing specific. `View choice` is one line only when the form
is obvious, with or without `Must show`; an open choice compares the real alternatives and what each hides
or loses. Do not invent alternatives or render every option. An explicitly requested unsupported type
requires a user decision before substitution. [Choose what to check](../references/02-choice/selection.md#choose-what-to-check)
before tracing the sources. Keep expected answers out of public reader questions.
Keep builds in separate `artifacts/builds/<n>/` directories; the root document is the delivered one.
Record deliberate omissions and why. Changes in source meaning require renewed
source/evidence reconciliation; geometry checks cannot accept those changes.
A new build never replaces the user's edited document without authorization. `Current document` names the build
delivered at the root. `Latest build` may be a separate candidate. Check the actual publication result and
[replacement rules](../references/01-context/folder.md#updates) before updating either entry. `none` in `Main path and roles` always carries its reason.
