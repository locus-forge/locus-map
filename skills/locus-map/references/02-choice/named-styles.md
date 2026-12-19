# When a notation or style is requested

Apply this table only when the request names a notation or style. Follow [the composition guide](visual-composition.md) for open choices.
Resolve `references/legacy/card-profiles.md` against the `drawSkillPath` URL from Map.
Check Map admission separately.

| Request | Map choice |
| --- | --- |
| C4 | Preserve C4 roles and boundaries. Default to `c4-reference-v1` on both `--source` and the research route (never substitute `compact-b-structure-v1`, which is retired with `PROFILE_RETIRED`). A custom `draw-scene-v1` scene can import `@locus-forge/locus-map/c4-scene` (or `ctx.c4` in `.mjs`) for reusable Person, Data Store cylinder, component, external, dashed/rounded boundary, and arrow primitives. Use a modern variant only if explicitly requested and supported on the chosen route. |
| Editorial | Use the one current Editorial style for a requested series of action cards, currently `editorial-v5`. |

A process, prominent titles or a request for cards alone does not name a style.
If the requested version is retired or unavailable, explain the limit. Offer the current version or a different composition for approval.
A saved document retains its geometry and bindings. A correction to mapped text requires source work. Opening a saved map does not require a new source build.
If the requested style fails at delivery size, show the concrete conflict before changing it.
