---
title: "Research and map construction through Pi"
type: guide
status: active
updated: "2026-12-25T21:40:45Z"
context: "workflow=locus-map-compact"
description: "Phases of the Pi workflow, input preparation, verifiable reading, and a separate assessment"
---

# Research and map construction through Pi

When a request explicitly opts into the formal verified R0–R7 route on a host with Locus Pi, the coordinator clarifies
only material unknowns, selects an available permitted executor, and prepares the launch parameters without asking the
user to pick Pi flags. Ordinary diagrams stay on the default Map route outside Pi. This guide describes the opt-in Pi
route, the `locus-map-compact` workflow; a formal check performed directly in an agent host without Pi is labeled
separately and is not reported as a Pi run.

## Phases

The workflow is a sequence of phases. Each phase admits a defined result before the next phase may start. An executor is
the model call that performs a phase; one executor may perform several consecutive phases in one call. The input names the
model of each executor in its `models` field.

| Phase | Code in logs and fields | Executor (`models` key) | Result admitted before the next phase |
| --- | --- | --- | --- |
| Request framing | `R0` | `researchAuthor` | The request verbatim, its frame, and reader tasks |
| Repository overview | `R1` | `researchAuthor` | Verified sources within the assigned scope |
| Components and boundaries | `R2` | `researchAuthor` | Components with descriptions and boundaries |
| Questions and depth | `R3` | `researchAuthor` | Reader questions and a depth decision for each object |
| Source dossiers | `R4` | `researchUnitAuthor` (parallel), `researchAuthor` (single) | One dossier unit per `expand`, with answers or gaps for every assigned question |
| Relations and scenarios | `R5` | `researchAuthor` | Relations, claims, and the sealed answer key |
| Views | `R6` | `researchAuthor` | The full `projection`: selected meaning, views, available coverage, and reasons for exclusions |
| Independent acceptance | `R7` | `sourceReviewer` | Separate acceptance of provenance, the original question, and the projection |
| Build | `authorBuild` | `mapAuthor` | One `author/map.mjs` from the accepted packet, built by the production `build-map` into scenes, PNGs, a bundle, and checks |
| Reading | `reader` | `reader` | First answers of a reader who sees only the public map and questions |
| Assessment | `assessor` | `assessor` | Assessment of the unchanged first answers against the answer key |

The codes are stable identifiers in the phase contract, logs, and input fields such as `through` and `returnTo`. The rest of
this guide uses the phase names.

In the small path (`researchMode: "single"`), one call performs Request framing through Views. In the large path
(`researchMode: "parallel"`), one call performs Request framing through Questions and depth, each Source dossiers unit gets its
own call, and one synthesis call performs Relations and scenarios and Views. Both paths then make separate calls for
Independent acceptance, Build, Reading, and Assessment.

Only parallel Source dossiers units use `researchUnitAuthor`. The preparer fills an omitted selector with
`openai-codex/gpt-6-luna:medium`; an explicit `provider/model:effort` selector overrides it. Request framing through
Questions and depth, synthesis, and the entire single path keep `researchAuthor`. Source review, map authoring, reading,
and assessment keep their own selectors.

The phase contract is `skills/locus-map-research/references/stages.json`; non-Pi post-R7 build, traceability, and
cold-reader rules live in `skills/locus-map-research/references/build-and-reading.md`. The workflow module is
`.locus-pi/workflows/locus-map-compact/locus-map-compact.workflow.mjs` with the Pi profile `dataflow-v1`.

## One result

An ordinary launch defaults to one diagram (`links: []`) when one readable view answers the question. New prepared inputs
capture `instructions.schemaVersion: 5` (retaining historical inputs with versions 2, 3, and 4 under the earlier
one-diagram rule). When a dense subsystem would exceed overview readability and `delivery` permits multi-view access
(`delivery.navigation: true` or `static-images`), Views (`R6`) may project one canonical model into an acyclic reachable
`overview → child` view chain (`1–32` views, `links: [{fromViewId, trigger, toViewId}]`, with `disclose` dispositions for
child-only objects), independently verified at Independent acceptance (`R7`) and authored via
`map.fromPacket({diagram, arrange, layout, views})`. The number of phases, executors, or check questions alone does not
set the number of views. Never silently narrow the question; return any remaining compromise to the coordinator.

Build does not open the viewer: in native execution, the reader separately calls `reader-start` before reading its surface.
A successful build receipt confirms construction; opening requires its own observation. The coordinator keeps one
`handoff.md` in the local `.locus-map/<diagram>/artifacts/` of the target project and links the materials of each phase in `artifacts/work/<run>/`.

## Rebuilding within the author call

The assigned `build` command permits at most 3 invocations per `authorBuild` call, including failures.
It reserves an invocation before building and writes each build into the next unused numbered directory,
starting with `r1-o0/builds/01/`, then `r1-o0/builds/02/` for the same attempt. A failed invocation still
consumes its number and allowance. Existing outputs are never overwritten, moved, or deleted; the fourth
invocation refuses with `BUILD_LIMIT` before any file or builder effect. The underlying builder still requires
a new dedicated output directory.

Before preparing a record, the command exclusively creates `calls/CALL_ID/build-NN.claim` as a permanent
slot marker. The marker alone spends the invocation, even if the process stops before any reservation JSON
is published. The live limit counts started invocations, that is, those that created their slot marker; a process
stopped before that first durable effect did not build anything and is not counted live. The authoritative limit
is the native-journal reconstruction at the next `prepare`: it counts every observed assigned `build` command,
including ones stopped before their marker, and refuses a successful build beyond the third. An existing reservation also spends its slot, including an empty, truncated, unreadable, or
schema-invalid file. Neither markers nor existing reservations are reused, overwritten, or removed.

Output numbers have separate permanent exclusive markers under `ATTEMPT/builds/.claims/NN`, shared by all
calls in the attempt. An interrupted number claim is never reused, and concurrent owners cannot select the
same output directory. Claiming a number leaves `ATTEMPT/builds/NN` absent for `prepareOutput`.
Published reservations in other calls are also respected when they predate the shared number markers.
Reservation and success records are then published as complete files by an exclusive atomic link from
temporary storage in the same directory. A successful result requires a closed,
schema-valid reservation/result pair at the same slot, with both output paths inside exactly the reservation's
`outputDir`; an orphan result or mismatched pair is refused.

Each successful command prints its own `authorPath`, `buildPath`, and `bundlePath`. The author may inspect
`build.json`, `metrics.json`, `layout-diagnostics.json`, `saved-vs-built.json`, and the assigned view PNGs under
`images/` from any of its successful builds, then correct geometry and rebuild. These returned build paths
extend the assignment's read paths; other attempts, private build files, and unassigned paths stay forbidden.

The accepted proposal must return exactly the paths of the last successful build in this call. Node finish
checks its saved command result and the author file's filesystem identity/change stamp; native reconstruction
also checks the actual command results and refuses any author write or edit after that build began. An author
correction after the last success requires another build before handoff. Reader preparation and `reader-start`
publish the selected build's bundle and PNGs, and the output verifier checks that same selected directory.
A build receipt proves construction, not readability or independent acceptance.

The live pair check fails early; files written under the same user cannot prove provenance against a hostile
author module. Native-journal replay at the next `prepare` remains the authoritative binding to the actual
assigned build command. The author stamp assumes a local filesystem that updates `mtime`/`ctime` on writes;
metadata-only changes such as `chmod` cause a safe refusal. Node finish rechecks the stamp after
`verifyMapOutput` executes the trusted author module, before publishing the successful response.

## Generated sources

`scripts/build-locus-map-workflow.mjs` generates the workflow module, `src/research/contract.js`, and
`scripts/lib/workflow/route.mjs`. Generated files are not edited manually: after changing `stages.json`,
`src/research/admission-body.js`, or the shared relation body policy, run `npm run build:workflow` and
`npm run check:workflow`.

`check:workflow` checks generated-output drift only. It runs in `validate` and the pre-push hook without requiring Pi.
Pi admission is a separate, required preflight before a native workflow trial:

```bash
npm run check:workflow
npm run check:workflow:pi -- --pi-root /path/to/locus-pi
```

Use the Locus Pi checkout actually loaded by the intended Pi host, with its dependencies installed, including `tsx`.
Alternatively set `LOCUS_MAP_PI_ROOT` to that checkout's package root. `--pi-root` takes precedence; relative arguments
resolve from the current working directory. No host-specific path or automatic discovery is used.
The check imports only Locus Pi's static `assertDataflowWorkflowSource` API and reads the generated workflow as text;
it never imports or runs the workflow and cannot continue into model calls. Missing Pi, dependencies, admission API,
a missing `dataflow-v1` profile, or rejected source make the command fail. `--workflow PATH` selects a saved source
for a regression check; by default the workflow path resolves from this repository's script, independently of cwd.

This deliberately differs from running Pi admission inside `check:workflow`: Map does not require Pi, and `validate`
must remain usable without it. There is no silent optional admission step in `validate`. A green `validate` alone
does not prove Pi admission; record the separate check against the actual Pi installation before a trial.

The research packet (`ResearchPacket`) and each phase result (`StageResult`) use `schemaVersion: 2`; the method is
`question-map-authoring-v2`. Domain admission belongs to `src/research/admission-body.js`; workflow execution to
`scripts/lib/workflow/compact-route.mjs`, `compact-admission.mjs`, and `compact-native.mjs`. A packet is limited to 1000000
characters. This is technical capacity, not a model budget.

## What is needed before launch

You need Node, an installed Pi with Locus Pi, available models that support structured `workflow_return`, local sources of
the labeled revisions or documents, a working Chromium for the production build, and a new results directory. These
capabilities are checked on the actual host; an earlier log does not confirm their availability today. Provider settings,
authorization, and Pi installation belong to Pi itself.

For `interactive-bundle`, the reader needs an actual browser tool. The builder's headless Chromium creates the official
scenes and PNGs but does not replace reading the interactive map. A missing tool, or missing evidence that the initial
context was complete, yields a targeted `incomplete` and keeps the confirmed prefix.

## Preparing the input and the finite budget

Prepare JSON with two fields, `inputValue` and `budget`. All values below are an example; paths, the question, revisions,
scope, and model selectors must match your launch. A model selector has the form `provider/model:effort` and is checked on the
actual host.

```json
{
  "inputValue": {
    "schemaVersion": 5,
    "executionMode": "fresh",
    "researchMode": "single",
    "unitConcurrency": 1,
    "contractVersion": 2,
    "methodVersion": "question-map-authoring-v2",
    "request": "Explain how a request passes through research, construction, and checking of the map.",
    "scopeIn": ["map research and construction"],
    "scopeOut": ["installation and accounts"],
    "language": "English",
    "audience": "A developer who is new to the project",
    "delivery": {"surfaces": ["interactive-bundle"], "viewport": {"width": 1440, "height": 900}, "cards": true, "navigation": false, "assistance": "none"},
    "projectRoot": "/work/project",
    "productRoot": "/work/locus-map",
    "artifactRoot": "/data/locus/map/project/overview/work/run-001",
    "chromiumPath": "/tools/chrome-headless-shell",
    "sources": [{
      "type": "document",
      "identity": "snapshot/flow.md",
      "root": "/work/source-snapshot",
      "revision": "snapshot",
      "path": "flow.md",
      "originRoot": "",
      "originPath": ""
    }],
    "models": {
      "researchAuthor": "openai-codex/gpt-6.1-sol:high",
      "researchUnitAuthor": "openai-codex/gpt-6-luna:medium",
      "sourceReviewer": "openai-codex/gpt-5.6-sol:xhigh",
      "mapAuthor": "openai-codex/gpt-6.1-sol:high",
      "reader": "openai-codex/gpt-6.1-sol:high",
      "assessor": "openai-codex/gpt-5.6-sol:xhigh"
    },
    "limits": {"maxResearchRounds": 2, "maxOutputCorrections": 1, "maxR4Units": 4}
  },
  "budget": {
    "concurrency": 1,
    "totalAgents": 13,
    "runtimeMs": 3600000,
    "timeoutMs": 300000,
    "toolCalls": 500,
    "turns": 500
  }
}
```

The preparer accepts only input with `schemaVersion: 5` and rejects anything else before any work with subject files,
including document copies. An external request may also contain `methodFiles: []` and, for carry-over, a closed `reuse`
selection of an earlier result. The fields `methods`, `instructions`, and a materialized `reuse` are forbidden in the source
`inputValue`: the preparer reads the methods itself, checks provenance, and returns the pair `{inputValue,budget}`. The large
path is selected with `researchMode: "parallel"` and an explicit finite `unitConcurrency`.

Earlier five-role v5 launch requests remain valid: preparation adds `researchUnitAuthor` without changing any existing
selector. Current prepared inputs and the generated workflow schema include all six roles, including in single mode
where the unit role is unused. An explicitly invalid selector is refused; it does not trigger the default.
Historical v4/v5 inputs without this role remain valid for journal verification and keep their recorded
`researchAuthor` unit selector. Reusing those units with a different selector requires fresh unit work; changing
only `researchUnitAuthor` leaves the coordinating and synthesis model dependencies unchanged. The preparer still
refuses v3/v4 inputs for new launches.

For `repository`, the `identity` field contains the HTTPS identity of the repository, `root` its local directory, `revision`
the full available commit, and `path` the relative reading scope (an empty string means the whole repository). For
`document`, the `identity` field becomes the portable `sources[].path`, and `root`/`path` point to the exact local copy. A
modified working file must not be presented as HEAD content: label it as a separate document copy. For a repository,
`originRoot` and `originPath` are empty strings. Sources must actually confirm the claims; an existing path does not prove
this.

The example labels a not-yet-copied document with `revision: "snapshot"`. The `--snapshot-documents` flag creates a new
directory before research, computes `sha256:<64 hex>` of the deliberately frozen external input, and keeps separate
`originRoot`/`originPath`. The resulting `prepared.json` contains the exact revision and the copy path. Without the flag,
the preparer writes nothing and requires a ready copy with a matching revision. Earlier directories and the original are
kept. The coordinator sets `delivery`, and Request framing receives it unchanged; static images do not provide cards or
transitions.

```sh
node scripts/prepare-locus-map-run.mjs --input launch.json --snapshot-documents /work/inputs/map-001 > prepared.json
```

The preparer checks the whole input, the paths, and the six finite budget axes. From the budget it creates
`inputValue.childLimits` (`timeoutMs`, `maxToolCalls`, `maxTurns`). If these fields are already present and differ,
preparation fails. It does not launch Pi; models are set by the input. Originals are not modified; the explicit flag
materializes only new copies. A later preparation error removes only the copy directory created by this call.

R is `maxResearchRounds`, including the first pass (1–4); O is `maxOutputCorrections` (0–4); U is `maxR4Units`, the number
of Source dossiers units (1–16 in the current research contract). The minimum number of calls is `N = 5R + 3O` in the small
path or `N = (U + 6)R + 3O` in the large path; an actual large pass uses `u + 6` calls for `u` assigned units. In the small
path, concurrency equals 1; in the large path, `1 <= unitConcurrency <= U` and `unitConcurrency <= budget.concurrency`
apply. Each `agent()` call receives explicit finite limits and `attempts: 1`. A child's own correction of its response
format within one call is part of the Pi contract and is not a second research attempt.

## Check and launch

```sh
node scripts/build-locus-map-workflow.mjs --check
node --check .locus-pi/workflows/locus-map-compact/locus-map-compact.workflow.mjs
npm test
```

Then run the **real** `workflow_check_source` with `mode: "dataflow-v1"`. With a source checkout of Locus Pi, its supported
equivalent command is:

```sh
npm --prefix /absolute/locus-pi run check:workflow-source -- \
  --mode dataflow-v1 /absolute/locus-map/.locus-pi/workflows/locus-map-compact/locus-map-compact.workflow.mjs
```

Map does not substitute this checker with a text search or its own syntax check. The generator result, passing tests, and
acceptance by the checker are three different pieces of evidence.

In a supported host, call the registered Pi tool `workflow` with `name: "locus-map-compact"` and **both** fields
`inputValue`/`budget` from `prepared.json`. For execution without an operator, pass the supported `noOperator: true`. A
programmatic call uses the real SDK and the registered tool, without substituting the model executor.

In the installed Pi, the command `/workflows run … --input-json …` passes only the input, and `--launch-json` is not
supported. Therefore the full prepared object is passed to the `workflow` tool; the budget must not be silently lost or
replaced with defaults. Before launching, check the actual API of the installed host.

This is the supported preparation path; it does not intercept manual Pi launches. If an operator bypasses it, the
post-launch check compares the native budget that was actually applied and rejects a mismatch; preventing costs before such
a bypass is not promised.

## Execution

Before the first write, Node repeats the check of project, product, source, Chromium, and output paths, including on a
direct typed launch. It creates a new `artifactRoot` with `.map-run.json`, which binds the directory to the current native
run and `inputRef`. A foreign, previously unclaimed, or symbolic directory is not accepted. This record confirms the
directory owner, not the truth of the research. Later preparation, finish, build, and final steps re-confirm it; the native
runtime is not edited.

A child's first subject action is the assigned `prepare` command (before it, only reading explicitly declared shared methods
is allowed). It reads the returned files, writes its `proposal.json`, calls `finish`, and passes the receipt object printed by
`finish` to `workflow_return`; it does not read `responsePath` or re-emit the full result (historical v2 runs: see
«Historical receipts» below). These are internal assignment commands. Before reading subject sources, writing a
proposal, building, or viewing, the executor reads its assignment and instructions in full and, except for the reader, the
current packet and contract. Instructions are saved once; changing them causes a rejection.

After the first write and before `finish`, every executor except the reader may fully rewrite its `proposal.json` or fix it in
place with a closed edit `edits:[{oldText,newText}]`. The checker reconstructs exact unique non-overlapping replacements from
the original text of each call and compares the final JSON with the verified materialized proposal. Approximate, ambiguous, overlapping,
and foreign edits fail. The reader saves its first answers with exactly one write. The Build executor creates and corrects
`author/map.mjs` only with full writes.

The Build executor uses only the issued `buildCommand`. Before geometry, the command binds the real Independent acceptance
result to its run, call, session, actual model, and a positive source reading; a substituted `accepted` is not enough.
Re-admission compares the real materials with the single producer and confirms the observed ranges; equivalent JSON
formatting does not change the subject input. Pi publishes exact receipts; Node reconstructs proposals and re-admits the completed prefix through the
shared core before dependent file actions.

### Reading sources

Subject sources are read only through `src/research/cli.mjs --workflow-context JSON --source-read JSON`, separately from
methods. A `paths` request lists the permitted scope; an `excerpt` request returns a range by scope and path or by
`sourceId`. The response contains explicit `nextAfter`/`nextStart`; the limit is 200 paths or lines and 16384 UTF-8 bytes
including metadata. One source file is at most 8 MiB; binary files, symbolic links, gitlinks, a wrong revision, and leaving
the scope fail. The completeness of Independent acceptance is determined by the union of actually read ranges. The reviewer
can open adjacent context and find a missed file within the coordinator scope, not only reread the author's quotes.

`M = childLimits.maxToolCalls = budget.toolCalls` applies to one physical call. The reading limit is `M × 16384` bytes per
call and `N × M × 16384` for the whole path. This is a check of observed supported commands, not isolation of an arbitrary
shell. Independent acceptance admits only the assigned materials, canonical commands, and writing its own proposal; an
unknown tool form is not evidence.

### Responses and decisions

A model proposal is the closed envelope `{schemaVersion:1,researchRevision,at,status,returnTo,payload,gaps,units}`.
For all seven duties (`research`, `units`, `synthesis`, `sourceReviewer`, `authorBuild`, `reader`, `assessor`), Node `finish`
first admits the proposal and computes its decision, then exclusively saves the full `{schemaVersion:2,proposal,decision}`
to the assigned `calls/<callId>/final-response.json`, then prints only this closed Map v3 receipt:

```json
{"schemaVersion":3,"kind":"materialized","responsePath":"/data/map/run/calls/call-0001/final-response.json","researchRevision":1,"at":"R6","status":"accepted","returnTo":"","gaps":[],"units":[],"decision":{"reason":"","gaps":[]}}
```

The example path is illustrative; the real path must exactly match the current run/call assignment. Other fields, including
`proposal` and `payload`, are forbidden. The child passes this object unchanged as `workflow_return({value: receipt})`.
It must not read the full result or generate its contents again. After successful `finish`, only the final return and its
supported format corrections are allowed. A failed save produces no successful receipt; an existing different result is
never overwritten. The result root, `calls` and call directories, proposal and response must be ordinary paths without
symbolic links. Ownership of the root is checked before dependent reads or writes.

The ordinary decision is `{reason:"",gaps:[]}`; terminal reasons are `no_progress` and `reader_capability_gap`.
The receipt keeps the proposal's original status even when a terminal decision stops the route. `responsePath`, bundle
contents and author code are not read by Pi's `dataflow-v1` automaton. Its only job is physical routing over the control
fields. Publication in `compact-call.json` and even a clean physical terminal result do not constitute subject acceptance.
A false receipt can schedule another physical call or stop the physical route; Node refuses its dependent preparation or
final verification before using an unadmitted result.

Node joins the actual call value, raw accepted `workflow_return` arguments and publication with the native run, input,
call, session, model and successful completion. Pi's own typed receipt stays v4. Map reconstructs the full proposal from
all sequential, complete, successful observed writes and exact edits before `finish`. Any failed write/edit still refuses
the handoff, even if a later edit and local `finish` succeed. The proposal and full materialization must structurally equal
the reconstructed values; equivalent JSON formatting is allowed. The current files are not independent sources of truth.
Node then repeats subject admission on the actual inputs, recomputes the decision, and compares it with the materialization
and every receipt control field before exposing a verified subject event. No content-digest pins are added to these files.
A leftover response after a timeout, cancellation or failed child remains diagnostic evidence, never an accepted call.

If `prepare` fails before issuing materials, the child returns the same closed v3 with `kind:"prepare-refused"`,
`responsePath:""`, the current revision and assigned stage, `status:"blocked"`, `returnTo:""`, `units:[]`, the ordinary empty
decision, and exactly one gap `{id:"prepare-refused",owner:<duty>,reason:<observed error>}`. No `finish` or subject file is
required. Only declared method reads completed before the refusal and the final return are permitted. Node reconstructs
the canonical blocked proposal from the exact observed error (including the supported installed-tool exit-2 envelope);
a fabricated reason, later subject work or a claimed refusal after successful preparation is rejected.

The `StageResult` header and snapshot of subject `inputs` remain subject-owned. The return target is set only by
`returnTo`; free text in `gaps[].owner` does not control the route. Author output still contains the exact three assigned
paths in its full proposal. Reader first answers remain a single write and reach the assessor unchanged.

### Historical receipts

New preparation remains launch v5 and captures `instructions.schemaVersion:5` (retaining the v3 receipt wire contract,
material-reading and edit rules, and admitting acyclic reachable `overview → child` view chains; saved v5 inputs with
instructions 2–4 retain the earlier single-diagram rule). Launch v4 and saved v5 inputs with instructions 1/2 expect the historical full Map v2
response, old finish output and a complete observed response read before returning. The saved launch contract selects the
expected receipt schema; inspecting the returned version alone is insufficient. Unknown versions and mixing v2/v3 in one
root are rejected. Final history verification explicitly uses saved methods and instructions; it does not authorize
continuing an old active root. A changed prepared instruction set requires a new preparation.

Both branches expose the same verified subject event after full audit. Reuse selection consumes that event rather than
assuming a proposal lives inside the raw Pi response. Instruction changes from 1/2 to 3 yield an explicit `refresh` after
auditing the old origin; transport wording is not excluded from dependency comparison. Compatible new roots retain the
existing R3/R4/R6, partial/full R4, kept-group and invalidation rules. Imported R4 values remain internal proposals with their
original provenance; they are not fabricated v3 receipts or new physical calls.

The deterministic replay uses an English adaptation of a saved result. The fixture retains the original size of
67,983 bytes. It exercises the real Node `finish`, observed writes, mandatory material reads, short return,
publication, reconstruction and repeated subject admission.

```sh
node --import ./tests/setup.mjs --test tests/workflow/compact-receipt.test.mjs
node --import ./tests/setup.mjs tests/workflow/compact-receipt-replay.mjs --out /data/map/receipt-replay
```

The output directory stores synthetic evidence and size measurements. The replay preserves the fixture's source
identities, revisions and R0–R6 payloads. It assigns fresh runtime paths, run, call and session identifiers and
method locations. It runs no model and does not verify the source claims. The original trial failed to complete
an edit and return a result. The short receipt avoids generating the same output twice. A future run must still
show whether it fits the timeout and whether the reader receives the full initial context.

A research `revise` returns to a phase from Request framing to Views and consumes R; an Assessment `revise` returns to Build,
consumes O, and keeps the projection. The Build executor may fix a mechanical error within its finite call; a final mechanical
rejection stops the path. If the Build executor finds the accepted projection impossible to author, it returns to research,
consuming R. The reader does not correct first answers. A wrong but complete answer is passed to Assessment; an empty or
incomplete answer fails.

All Source dossiers units are checked before the group result is selected: a wrong form stops the path; then `blocked` takes
priority over an admissible `revise`; otherwise the earliest return phase is selected. Only a fully accepted group admits
synthesis. Repeating a finding with the same `id`, `owner`, `returnTo`, and assigned unit without changed material inputs or
result yields `no_progress`; rephrasing `reason` is not progress. The composition comparison keeps geometry, text, style,
and relations, ignoring the native seed, version, timestamp, and identity renumbering. A changed revision number or path does
not count as progress. Each attempt writes a separate directory; earlier results are kept.

### Reading and Assessment

The reader receives a public copy of the map, the questions without the answer key or hints, and the view numbers from
ordinary navigation. The tool audit admits only the assigned instructions and public questions, the public PNGs for
`static-images` (each is the builder's `images/<viewId>.png`, exported from the static snapshot, so the image itself carries
the map title, reader question, and legend), writing its own proposal, and the exact `prepare`, `finish`, and
`reader-start` commands. Direct reading of bundle JSON or private inputs, a free shell, an edit, or an unknown tool make the
answers unusable; they are not normalized into clean first answers. This is an observed admission of accesses, not file
isolation. For reading, a read-only server owned by the call is started. Startup is limited to 5 seconds; a repeated start
fails. The server closes when the reader finishes, on cancellation, on the final outcome of the launch, or no later than the
child timeout plus 5 seconds. Foreign processes are not stopped.

The assessor separately receives the unchanged first answers and the answer key. Final admission requires real sources, a
verified file, full reading of the needed surface, independent calls, and an accepted assessment. The ordinary installed SDK
does not yet attest the reader's full initial context: the branch log does not prove the absence of unrecorded
`forceSystemPrompt`/`emitContext`. Therefore this host keeps `incomplete` with a specific gap; a positive full native
end-to-end run is not claimed. A model flag does not lift this rejection.

## Phase rules

Questions and depth is rejected if a question is not assigned to any `expand`, or an `expand` has no question. Zero Source
dossiers units are allowed when there are no questions and no `expand`; the aggregator then admits an empty group through
the shared core. Otherwise each unit gets an identifier prefix and a share of the limits. Missing, duplicate, or foreign
units, empty answers, and unknown references are rejected before Relations and scenarios.

Views and Independent acceptance reconcile the projection with the authoring API. Navigation `links` between views must be
acyclic and keep every view reachable from the root; going back is done through history with `Back`. Cycles in the semantic
relations of the model are a separate case and are not forbidden by this constraint. The final structural admission
belongs to the production chain validator.

A return to a research phase increments the revision, consumes R, and restores the accepted prefix **strictly up to** that
phase. Unaffected facts are kept on a return to Source dossiers, Relations and scenarios, or Views. Source dossiers extend
the source catalog of Repository overview, so a return to any earlier phase withdraws the whole dossier catalog: facts, the
sources that dossiers added, gaps, and unit results. A return to Components and boundaries or Questions and depth keeps
exactly the sources that the admitted Components and boundaries consumed. In every return, dependent conclusions, the
projection, Independent acceptance, Build, and the later phases lose admission. A return only to Build consumes O. A return
to the current phase is allowed; a return to a phase not yet passed is not. An exhausted limit yields `incomplete`; missing
access yields `blocked`. On an execution or publication error, dependent calls are not executed; the completed part is kept.

## Carry-over and continuation

The preparer distinguishes `executionMode: "fresh"` and `"verified-reuse"`. In the second mode, the external `reuse` has the
form `{origin:{projectRoot,runId},through,unitIds,edit:{target,unitIds,instruction}}`, where `through` is `"R3"`, `"R4"`, or
`"R6"` (Questions and depth, Source dossiers, or Views) and `edit.target` is an empty string, `"R4"`, or `"R6"`. A new launch
gets a new `artifactRoot`; the earlier log and input do not change. The origin must be a fresh root of this workflow;
otherwise the preparer reports that research runs again.

Importing through Views starts a fresh Independent acceptance; importing through Source dossiers starts a fresh synthesis of
Relations and scenarios and Views. Individual Source dossiers units can be selected only with an import through Questions
and depth in the large path; saved and fresh results pass a shared full barrier. When all units are saved, no new dossier
calls are made. A later return in the same launch does not restore the initial import. A Views edit is passed to synthesis;
a Source dossiers edit only to the specified units and the dependent synthesis. The original request remains verbatim.

A return to Source dossiers keeps the accepted dossier catalog (facts, added sources, gaps, unit results) as incremental
input of the next dossier round, so a retried round depends on the earlier one. An import through Source dossiers or Views
therefore also carries `prefix.kept`: each earlier accepted dossier group that such a return kept. Node replays every kept
group through domain admission on the same earlier phases, applies the same return, and only then admits the selected
dossiers. A kept group stays rejected (see "Rejection and invalidation" below): it is never a selectable phase or unit and
only reproduces the input that the accepted retry consumed. Kept groups and their units are listed separately in
`compact-imports.json` and count toward the import limit. The replayed return advances the packet revision, so the new
projection names that revision while the launch keeps research revision 1; import records name the applied packet revision
as `currentRevision`. An import through Questions and depth starts Source dossiers without kept input, so units of a retried
round are refreshed. A return to Questions and depth or an earlier phase withdraws the whole dossier catalog and leaves no
kept group: a later import through Source dossiers or Views replays only the selected prefix at the first packet revision,
and an import through Questions and depth reuses the selected units because the withdrawn round is not part of their
assigned input.

Applicability is determined by the full assigned subject input, method, executor, model, criteria, and exact sources. The
preparer reports `reused` or `refresh` with a reason; doubtful independence means a repeat. After the input is fixed, a
dependency change stops the current root rather than changing the chosen branch. Node reopens the origin before phase
preparation, the build, and the final check. The separate publication `compact-imports.json` and the application records
distinguish imported phases and units from real physical calls. Import is limited to research. A changed result is built
anew and gets a new Independent acceptance, new first answers, and a separate assessment. An earlier saved document can be
opened without regeneration; its acceptance does not become evidence for the new result.

The optional `methodFiles` is a finite list of `{id,path,duties}`. Each path points to a real regular UTF-8 file without
symbolic links; `duties` are chosen from `research`, `units`, `synthesis`, `sourceReviewer`, `authorBuild`, and `assessor`.
Only a normal absolute path or a normal path relative to the confirmed working directory is allowed; empty segments, `.`, and
`..` fail before path resolution. Directories and hidden home-directory resolutions are not supported. The reader keeps only
its public set. The texts of methods and instructions are fixed as inputs, and observed reads are reconciled against them;
this is not an attestation of a hidden initial context.

When project drawing preferences apply, pass the preferences file in `methodFiles` with
`id: "project-drawing-preferences"`, its resolved absolute `path`, and `duties: ["authorBuild"]`. On a revision, keep
the original public diagram request verbatim in `inputValue.request` (because the blind reader sees it), pass actionable
layout feedback as a run-local method for `authorBuild`, and send disputed facts as source-verification questions to the
research duties rather than `reader` or `assessor`.

Map limits: 32 imports (the prefix, each kept dossier group, and each imported or kept unit), 64 method files, 1 MiB UTF-8 per
file, and 4 MiB for the whole serialized prepared input; exceeding a limit reports the composition. The full budget `5R + 3O`
or `(U + 6)R + 3O` applies under carry-over as well. The packet limit and the source-reading limits remain separate.

### Rejection and invalidation

A completed native call, an accepted subject result, and the applicability of its inputs are separate facts. `revise`
forbids reusing the named phase and its consumers, even when `research_round_limit` or `no_progress` stopped the run before
a new revision was created. The saved packet of a stopped run is a snapshot; on its own it grants no admission.
`selectCompactReuse` restores the admissible prefix from verified events without changing the origin. Choosing a rejected
prefix or unit reports `REUSE_ORIGIN_INCOMPLETE` or `REUSE_ORIGIN_UNIT`.

For example, Independent acceptance finds a factual error from Source dossiers, and the run returns to Source dossiers. The
coordinator records the specific wrong fact and the check that missed it. Request framing through Questions and depth
remain carry-over candidates with unchanged inputs, while Source dossiers through Views and the dossier units lose
admission. The continuation uses a new `verified-reuse` root with `through: "R3"` and `unitIds: []`; research after
Questions and depth and Independent acceptance run again. A return to Views keeps Source dossiers eligible for carry-over.
Carry-over boundaries are only the three listed above. On `blocked` without `revise`, do not invent a semantic refutation of
accepted research.

A non-accepted research or synthesis response may admit phase rows before the phase it rejects. After `blocked` they all
remain; after `revise` only the rows before the return target remain. They precede the return point, so the domain correctly
keeps them. Selection counts only accepted calls, so a prefix that needs such a row reports `REUSE_ORIGIN_INCOMPLETE`, and
that research runs again. This refuses reuse; it never imports an input that differs from the one the origin admitted.

Reproducible deterministic example:

```sh
node --import ./tests/setup.mjs --test tests/workflow/compact-reuse.test.mjs
```

It checks carry-over through Views with a new Independent acceptance, refusal after the budget is exhausted in the small and
large paths, unit invalidation, a no-progress stop, and restoring the admissible prefix with a new suffix. The source event
snapshots stay unchanged. These are domain admission tests, not a model run, not confirmation that sources are true, and not
visual acceptance. The native input, results, index, and journal belong to Pi; no separate workflow journal is created here.

## Where the files are

In the new `artifactRoot`:

- `author/map.mjs`: the author source;
- `native/<artifactId>.json`: the exact bytes of the published research packet;
- `native/<artifactId>.bindings.json`: local source bindings;
- `build-r<revision>-o<correction>/`: a separate build for each attempt: `build.json`, `model.json`, `chain.json`,
  `<model-id>.locus-map.json`, `scenes/`, `images/`, metrics, and the saved-scene comparison;
- `build-…/private/`: the research packet and the answer key; the answer key is not given to the reader before their answers.

Native Pi saves the log, typed receipts, the execution source, and the artifact index in its `runDir`. In the current
supported location, this is `<projectRoot>/.locus-pi/runs/<runId>/runtime/`. Map reads the documented `artifacts/index.json`
of version `locus.workflow.artifacts.v1`; `name` is a label, not a path. The reader uses the full native ref and checks the
existing Pi identity, size, and path boundaries. The JSON is not retyped by the model. An unknown version or a different
location requires a compatibility check by the Pi owner.

In the report, `receiptIdentity` distinguishes `bound` and `fresh-unavailable`. The second value means a standard fresh Pi
receipt for which suitability for answer reuse has not been proven. It is admitted only with a confirmed root launch without
replay, consistent call counters, and links between the launch, phase, artifacts, and child session. Mixed modes, foreign
artifacts, and unknown versions are rejected. This is not a resume permission.

Pi records call admission before the model launch. Therefore a stop by `runtimeMs` or `totalAgents` may leave the last record
in `replay.ndjson` without `agent_start`. The checker links it with the budget log and the expected next phase, returns
`preDispatchStop`, and keeps only the confirmed prefix. Such an attempt is not counted as a performed model call; a
successful launch requires a full match of admissions and actual calls.

## Post-launch check and acceptance

```sh
node scripts/verify-locus-map-workflow-run.mjs \
  --project-root /work/project --run-id REAL-RUN-ID --out verification.json
```

The check restores the packet from **observed child writes and verified materializations**, bound to actual native typed
receipts, and matches them against the published transitions,
executors, actual models and efforts, and budget. Then it repeats the semantic compilation of the final `map.mjs`, compares
the model and the chain with the bundle, and checks the real build result. A packet file substituted by the builder does not
change the source of truth. Pi replay of an earlier launch is not admitted.

Code 1 means a confirmed candidate or an unfinished part; 2 means inconsistent evidence. The current route returns
`accepted: false` and `missingEvidence`: the check of full source access, the cold reading, and the assessment of first
answers are not yet closed by native execution. Structurally valid forms of `evidence.sourceReview`, `evidence.reader`, and
`evidence.assessment` do not by themselves open acceptance. Synthetic logs check the admission and rejection logic; they do
not prove a model launch, the truth of the sources, or understanding of the map.

## Explanation method and supported views

The local method is `skills/locus-map-research/references/explanation-design.md` relative to the product root. It requires
keeping the question, establishing the mechanism from the sources, choosing a coherent overview and the necessary details,
then checking that the meaning can be restored from the map. The language and audience specified in the input are kept
unchanged.

Reading and Assessment are separate executors: the reader never sees the answer key, and the assessor compares the
unchanged first answers with it. Observations are checked separately from the completeness of the initial context.

Research and `.mjs` admit one sufficient view and at least one meaningful task. `semantic`, `decision`, `component`, and
`sequence` views are supported; the profile `compact-b-scenario-candidate-v1` keeps its node roles and conditions in
`semantic`/`decision`. Technical limits are 500 nodes and 2000 relations, 32 views and 64 transitions, while a smaller
declared `maxNodes` is kept. Views checks the whole published model in the profile of the first view and each view
separately. This does not replace the independent check of meaning and readability.

## Relation card content

Source dossiers establish what is transferred, saved, or read and under which constraints; Relations and scenarios form a
short action and, when needed, a body; Views keep the body exactly and check the available coverage; Independent acceptance
checks the grounds of the full explanation. Build carries the body into the canonical model, and the card displays it
through the shared bounded format from [the model contract](MODEL-CONTRACT.md). A deterministic admission check is not
evidence of a live model launch.
