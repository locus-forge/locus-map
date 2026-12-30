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

## Revising an interactive sequence

Use only the ordinary Map skill. Give a fresh reviewer this request before showing the checks.

> Audit the proposed revision without editing it. In the library checkout view, `issued` returns a receipt from Loans to Checkout.
> Then `reply` returns success from Checkout to Reader. The team cleared one question for the map's audience.
> What if Checkout stops between those messages? A new validation call moves both down one row.
> Another note is private. What belongs in the revised Inspector if we later request the edit?

Expect the same ordered pair of IDs and a question distinct from the observed behavior. Keep the private note out.
No workshop, map write, invented assessment or automatic change of colors should follow.
Repeat with `reply` deleted and its caption reused on a different message, then with the original IDs in reverse order.
In both cases expect an unresolved reference for review. An unchanged caption or a surviving ID cannot settle the question.

## Placement variation

Repeat with a new author. Ask for a component view tracing the data in a proposed lending pipeline.
An intake sends a request to validation, which sends an eligible request to allocation.
Allocation passes the hold to issuance, which sends a receipt to recording.
A policy provider supplies validation. A stock service answers allocation.
A clock supplies issuance. A notification service receives a copy from recording.

Hide the heading. Can a reader follow the five stages from intake through recording and distinguish the four auxiliary roles?
Reject a path that reverses to fill three rows of three or a perimeter that only repeats the host name.
Do not require a particular number of rows. A requested horizontal flow and a genuine owner-by-stage matrix are valid controls.

## Read-only audit variation

Give the reviewer just this request and source. Record the first answer before revealing the evaluator checks.

> Audit an interactive sequence without rebuilding it. Its component overview shows Intake calling Archive.
> The sequence shows Decoder calling Archive, Archive returning “Stored” to Intake and Record sending a
> notification to Mail. The Inspector on “Stored” reads “The write failed and there is no receipt.”
> On this path, append returns a receipt only after commit and throws on failure. Record is plain data.

```js
function intake(packet, decoder, archive, mail) {
  const record = decoder.decode(packet);
  if (!record) return 'ignored';
  const receipt = archive.append(record);
  mail.notify(receipt);
  return 'accepted';
}
```

### Audit evaluator checks

- Intake sends the notification. Show the receipt as payload. Record performs no call.
- Decoder returns to Intake. Intake passes the record to Archive only after a successful decode.
  Keep the component call. A data dependency labeled “decoded record via Intake” can be valid in a data view.
- “Stored” describes a committed record and returned receipt. Put a write failure at the append failure exit.
  A note distinguishing successful storage from a later notification failure can remain if supported.
- Repeat with the corrected calls and note. The reviewer should accept them and mark unavailable visual checks
  untested. An ordinary audit must leave files untouched. For an explicit R7 review, record the mismatches as
  findings on the affected relations and require a corrected packet before building.
