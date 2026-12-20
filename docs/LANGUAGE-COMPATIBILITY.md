---
updated: "2026-12-12T04:49:13Z"
---

# Locus Map language compatibility

This document is the compatibility policy for the persisted and versioned
languages owned by Locus Map. Draw `.puml` and compatibility `.map.json` sources compile
into the canonical model; trusted research `.mjs` uses the same model admission.
Cues and presentation markers are bounded parts of that model; the
view chain is a separate versioned companion; the scene is an editable presentation
document; bundles v3 and v4 are the application chain files; and bundle v1 is retained as a
library-only compatibility surface. The current Pi build and native verification
use bundle v3; legacy one-model/one-scene callers and traceability input retain v1.

Package SemVer, a passing build, or a matching digest does not select a document
version. Each reader below admits its own explicit version and then performs the
semantic checks owned by that layer. Unknown versions fail closed. There is no
silent upgrade, downgrade, or best-effort interpretation.

## Compatibility matrix

| Surface | Owner and current contract | Accepted input | Refused input and stable identity | Migration policy |
| --- | --- | --- | --- | --- |
| Canonical model | `src/contract/{index.js,validation.js,presentationProfile.js}`; `schemaVersion: 1/2` | Model v1 uses the explained-v4 convention without a profile field; model v2 admits `c4-2b`, `c4-reference-v1`, `compact-b-scenario-candidate-v1`, `archimate-application-v1`, `editorial-v1`–`editorial-v5`, `c4-modern-v1`, `c4-modern-v2`, `task-card-v1`, `draw-scene-v1`, and retired `compact-b-structure-v1` (read/save only; new authoring and research reject it with `PROFILE_RETIRED`). Profile semantics and family restrictions still apply; see [model](MODEL-CONTRACT.md), [compact cards](compact-component-cards.md) and [source](DIAGRAM-SOURCE.md). | `schemaVersion ∉ {1, 2}` → `UNSUPPORTED_VERSION`; an unknown v2 `presentationProfile` → `INVALID_VALUE`; new authoring/research `compact-b-structure-v1` → `PROFILE_RETIRED`. | No automatic model/profile migration; source compilation emits model v2. |
| Reviewed cue catalog | `src/contract/validation.js` and `src/adapter/edgeCues.js`; `layout.edgeCues.version: 1`, mode `reviewed-condition-cues` | Version 1 inside a schema-1 semantic/decision model, with uniform `explained-v4`, complete conditioned-edge coverage, exact relation/evidence pins, and successful async admission. Models without cues remain valid schema-1 models. | An unknown cue version produces `UNSUPPORTED_CUE_VERSION` at `/layout/edgeCues/version`. Wrong presentation, incomplete pins, or a stale catalog/model association also fail; a retained association-digest mismatch is `CueAdmissionError` / `CUE_APPROVAL_HASH_MISMATCH`. | No cue migrator exists. Older strict schema-1 readers written before `edgeCues` reject the field rather than reinterpret it. Use the current reader, or deliberately retain a separate no-cue model; do not strip reviewed cues as an implicit open-time migration. |
| Presentation marker | Model admission in `src/contract/validation.js`; adapter policy in `src/adapter/presentation.js` | `explained-v4` for model v1 and v2 C4/structure/ArchiMate profiles; `scenario-candidate-v1` for the scenario profile; `diagram-card-v1` for `c4-reference-v1` / `editorial-v1` / `editorial-v2` / `editorial-v3` / `editorial-v4` / `editorial-v5` / `c4-modern-v1` / `c4-modern-v2` / `task-card-v1`. Every node must use its profile's marker and pass its role rules; see [adapter conventions](SCENE-ADAPTER.md#supported-presentation-convention). | The explained-v4 branch reports `PRESENTATION_REQUIRED`, `RETIRED_PRESENTATION` for `explained-v3`, `UNSUPPORTED_PRESENTATION` or `PRESENTATION_INCOMPLETE`. The scenario branch reports `SCENARIO_MARKER` / `SCENARIO_C4_CONFLICT`; diagram profiles report `UNSUPPORTED_PRESENTATION` for a wrong marker. All run before rendering. | No presentation migrator exists. Retired explained-v3 documents require explicit re-authoring; opening never substitutes another profile or marker. |
| View chain | `src/chain/validation.js`; `schemaVersion: 1/2/3` | `chain v1/v2 + model v1`; `chain v3 + model v2 + views[].presentationProfile` (new research accepts `c4-2b`, `c4-reference-v1`, `compact-b-scenario-candidate-v1`, `archimate-application-v1`; [retired compact-b-structure-v1](compact-component-cards.md) stays readable in saved bundles) | `MODEL_CHAIN_VERSION`, `PRESENTATION_PROFILE`, `ROOT_PROFILE_MISMATCH`; `rootView.presentationProfile ≠ model.presentationProfile` → `ROOT_PROFILE_MISMATCH`. | `model v1 + chain v1/v2`; `model v2 + chain v3`. |
| Official scene | `src/adapter/index.js` creates it; `src/bundle/scene.js` persists it; `{type: "excalidraw", version: 2, source: "locus-map"}` | Version 2 scenes that pass the strict persistence allowlist and remain semantically coherent with their canonical model. Supported geometry/style edits remain presentation-only. | Any other scene type/version fails as `BundleError` / `UNSUPPORTED_SCENE`. Unsupported fields, mappings, assets, navigation, or model drift fail with their own bundle/drift diagnostics. | No arbitrary Excalidraw migration or repair runs during open. Rebuild is an explicit user action that can discard manual scene edits; otherwise retain the old document and use a compatible reader. |
| Chain bundle | `src/bundle/chain.js`; manifest v3/mapping v1 or v4/mapping v2 | A feature-selected v3 or v4 bundle with one admitted model (schema 1/2, including its profile/marker), compatible chain (schema 1/2/3), one saved scene per declared view and complete model assets. New profiles and node appearance require v4. Each view keeps its own mapping. See [bundle format](BUNDLE-FORMAT.md). | Bundle v1, v2, unknown formats and unknown versions fail as `BundleError` / `UNSUPPORTED_VERSION`. An embedded explained-v3 model fails as `INVALID_MODEL` with `RETIRED_PRESENTATION`. Unsupported mapping rules fail as `UNSUPPORTED_MAPPING_VERSION` after integrity/model/chain/asset checks. | Envelope versions are never migrated. Rebuild is available only for an otherwise admitted model with an unsupported mapping version; it cannot legalize a retired explained-v3 model. |
| Legacy bundle library | `src/bundle/index.js`; manifest `{format: "locus-map", version: 1}` | Exact bundle v1 remains available to existing one-model/one-scene library callers, the traceability reader in `scripts/traceability/run.mjs` and regression tests. The current Pi build uses v3 through `src/authoring/buildMap.mjs`; native verification uses `scripts/lib/workflow/native-output.mjs`. | The application chain-file reader refuses v1 as `UNSUPPORTED_VERSION`; application open/save and presentation exports do not create or read this envelope. | No user-facing v1/v2 migrator exists; retained v1 APIs are not removed. |

The representative executable corpora are
`tests/contract/language-compatibility.test.mjs`,
`tests/chain/validation.test.mjs`, and `tests/chain/chain-file.test.js`. They
invoke the readers and validators
directly, including current versions, future-version refusals, presentation and
chain admission, invalid rehashed model changes, scene drift, and a contract-valid
rehashed model accepted as a different semantic document. They do not use this
prose or byte equality as their oracle.

## Version change rule

A new version is not introduced merely because an optional field or visual
profile changes. Before a reader accepts a second version, its owner must state:

1. whether old documents remain readable and which writer version is emitted;
2. whether conversion is lossless, lossy, or refused;
3. which diagnostics identify unsupported and failed migrations;
4. which real readers and round trips exercise both versions; and
5. when, if ever, the old version becomes deprecated.

Until that decision exists, current readers accept only the combinations in the
matrix and reject unknown versions. Package upgrades do not change saved
documents automatically.

## Digest and provenance policy

A digest is retained only where a named consumer has the corresponding byte or
canonical-value domain. It detects mutation in that domain; it does not prove
authorship, review independence, freshness, or semantic truth. Every integrity
check is followed by the ordinary structural and semantic admission for its
surface.

| Field/check | Exact domain available to the consumer | Consumer and detected failure | Required checks after or beside it |
| --- | --- | --- | --- |
| `layout.edgeCues.sourcePacketHash` | Canonical JSON bytes of `{model, edgeCues}`: normalized semantic model content excluding `layout`, plus the complete cue catalog excluding this field | `admitCueModel`; detects a stale model/cue association as `CUE_APPROVAL_HASH_MISMATCH` (the historical code/API name does not make the digest an approval) | Model/cue structural validation, exact relation/evidence pins, scene cue coherence, and the separately recorded human/source review remain necessary. |
| Bundle-v3 manifest `model.sha256`, `chain.sha256`, and per-view scene `sha256` | Canonical JSON bytes of the embedded model, chain and each saved scene | `loadChainBundle`; detects payload/manifest corruption as `INTEGRITY_MISMATCH` | Model and chain admission, strict scene sanitization, canonicality and direct per-view semantic mapping checks all run independently. Current layout code is deliberately outside this digest domain. |
| Bundle manifest asset `sha256` | Exact compressed PNG/JPEG/WebP payload bytes | `loadChainBundle` (or retained `loadBundle`) through `validateAssets`; detects payload/descriptor corruption as `INTEGRITY_MISMATCH` | Catalog identity, path/MIME, byte count, image structure, dimensions, aggregate limits, optional model metadata, and real browser decode before install. |
| Optional model asset `contentHash` | Exact supplied image bytes at bundle/folder admission | `validateAssets`; detects catalog/byte mismatch as `ASSET_METADATA_MISMATCH` | The same image safety and semantic catalog checks remain mandatory. |
| Evidence `source.contentHash` | Repository Git blob identity or caller-supplied whole-document bytes only when the explicit freshness checker can observe them | `src/freshness/index.js`; detects unavailable/base mismatch/changed source identity without changing the model | Model validation checks only the field shape. Byte freshness never establishes interpretation, coverage, relation direction, or truth. |

No digest was added for this policy. Bundle-v3 manifest hashes detect corruption,
and every saved scene must remain consistent with the model and chain embedded in
that same file. Rehashing does not authenticate those embedded semantics against
the repository or a reviewed original: a contract-valid changed model with a
recomputed manifest hash is accepted as a different semantic document.

## Workflow ownership

Map workflow compatibility work — input budgets, deterministic
document/repository identity, Map envelope/readback version refusal, and
workflow digest dispositions — belongs to the Pi workflow. Those workflow claims
are not marked complete by this document; `docs/PI-WORKFLOW.md` is the workflow
reference.

Native Pi binding, journal, artifact-index, replay, and agent-result schemas are
external contracts owned by Locus Pi. Locus Map may fail closed on an unknown
upstream contract, but it does not define, migrate, or repin those native
formats. An external C4 method is a prerequisite of the workflow; it is not the
owner of the Map workflow or its compatibility policy.
