# Plan related pages together

Use this route for multiple finished diagrams. Several alternative drafts of the same page are a single visual choice.
Start with the [library and existing page addresses](folder.md#spaces-pages-and-hierarchy). Preserve the requested number and scope.

## Choose the first page

1. **Outline the set.** In the lead page's [handoff](../../assets/artifact-handoff.md), keep one row per page.
   List the destination, reader task, inputs shared with other pages, links and owner. Link to each page's own handoff for current progress.
   Name the system once on the parent overview; omit that repeated system prefix from nested child titles in **Contents** ([technical titles](../04-author/connected-diagram.md#technical-architecture-maps)).
   Choose a lead page to hold this outline. If none is specified, use the first representative one. Do not create a cover page solely to store the outline.
2. **Choose by risk and dependency.** Start with a page that can settle a shared decision on real data.
   If the difficult part is a return call, start with that exchange even when an overview will come first in Contents.
   Make unresolved dependencies visible. Never infer execution order from the page order.
3. **Agree on the form.** Show the complete outline with the [required sample](../03-preview/component-checkpoint.md).
   Reuse an approved choice only where it fits. A C4 card sample cannot settle the order of a message exchange.
4. **Finish one page.** Follow [steps 2–6](../../SKILL.md#2-choose-what-the-full-diagram-will-explain) for the representative page.
   Inspect actual labels, evidence and a difficult transition at reading scale before repeating those choices.
   Continue after the applicable checks pass. Wait for the user only where approval is required or explicitly requested.

## Continue after a page

1. **Check readiness.** Compare each page's sources, approved form, latest build and outstanding findings with its handoff.
   Keep a failed check visible. An existing file alone cannot release dependent work.
2. **Choose the next page.** By default, finish one ready page at a time, returning to step 2 for its own view and route.
   When parallel work is authorized, only split pages with settled shared inputs and disjoint topic folders.
   Before the first page passes, authors may gather independent facts within their assigned scope. Keep untested shared choices out of other full builds.
   One integration owner updates shared navigation. An unresolved shared fact holds only the pages that depend on it.
3. **Recover.** When an interface changes, reopen the affected facts, labels, links and dependent pages. A misplaced caption only reopens the local build and reading checks.
   Follow [the revision rules](revise.md) for protected edits and research. Record a missing fact or decision and who can supply it before stopping.
4. **Deliver the set.** Use [step 7](../../SKILL.md#7-deliver-the-requested-set) when all requested pages are accounted for.
   For broken navigation, repair the target or link, then recheck the affected pages and return paths. Report incomplete pages explicitly.

Use `[[links]]` for separate documents. Use `chain.links` only for admitted views of one model, as described in `skills/locus-map-primitives/SKILL.md`.
A single research run yields one view with no links. Keep cross-document jumps in the library.
Add a [visual contents page](folder.md#project-main-page-mainmainmjs) when requested.

## Lending service example

| Page | Reader task | Shared input and next link | Owner |
| --- | --- | --- | --- |
| `loans` · C4 | Identify who writes the ledger | Confirm `LoanIntake` and `LoanLookup` against the [loan contract](../../assets/examples/loan-contract.json). Link intake to `issue`. | API author |
| `issue` · message sequence | Follow a loan request and its reply | Reuse the approved interface name. Link the eligibility check to `refusal`. | Interaction author |
| `refusal` · conditions | Explain when the service refuses a loan | Confirm the eligibility rule and show the refused outcome. | Policy author |

Check the [two callers](../../assets/examples/README.md#check-a-c4-view-with-two-callers) first. If intake changes name, check the overview and its caller.
A reader arriving directly at `refusal` still needs to see who tested eligibility. A source workflow can show the guard.
Use research for a verified claim or canonical decision view. No new diagram is needed to move a label on `issue`.
