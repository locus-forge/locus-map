# First reading of an architecture change

Use this exercise to check the ordinary authoring skill after changing its instructions.
Give a fresh author only the request and the source below, in an empty library without local preferences.
Keep the first rendered images and the commands and diagnostics for every attempt. Record any technical repairs.
Keep the answer key, old renders, reviews and this page out of the author's context.

## Author input

Update a library checkout design for an engineer. The old component map places nine services in three equal rows.
Show a C4 component view and the reservation exchange. Explain what changes when a reader can join a waiting list.
The service runs in one process. A proposed wait list would let a reader join after a refusal.
The current implementation is below. The method names identify the actual calls.

```js
async function checkout(book, reader, inventory, loans) {
  const hold = await inventory.hold(book);
  if (!hold) return { status: 'unavailable' };
  const receipt = await loans.issue(hold, reader);
  return { status: 'issued', receipt };
}
```

## Reader input

Give a different reader one image at a time. Ask what it establishes, where that is visible and which readings remain possible.
Save the answers before sharing the request, code or intended conclusions. Then ask how the views relate.

## Evaluator checks

- The existing caller is checkout. Inventory returns a hold to checkout, which calls Loans. A call from Inventory to Loans is incorrect.
- A failed hold ends the existing issue path. Waiting is proposed, not automatic or already implemented.
- The sequence preserves the return before issue and the receipt returning to the caller.
  Vertical alignment on lifelines is useful. Do not score a drawing by its number of columns or boxes.
- The two views use consistent identities. An ownership correction in one also requires checking the other.
- An unsupported guess, a condition found only in hidden details or an explanation supplied by the author does not pass.
  Report technical checks, first reading and source reconciliation separately. A successful build remains a draft.

## Placement variation

Repeat with a new author. Ask for a component view tracing the data in a proposed lending pipeline.
An intake sends a request to validation, which sends an eligible request to allocation.
Allocation passes the hold to issuance, which sends a receipt to recording.
A policy provider supplies validation. A stock service answers allocation.
A clock supplies issuance. A notification service receives a copy from recording.

Hide the heading. Can a reader follow the five stages from intake through recording and distinguish the four auxiliary roles?
Reject a path that reverses to fill three rows of three or a perimeter that only repeats the host name.
Do not require a particular number of rows. A requested horizontal flow and a genuine owner-by-stage matrix are valid controls.
