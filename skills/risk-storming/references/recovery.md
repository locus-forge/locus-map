# A crash after a durable write

This fictional design is a preparation example. Keep it out of an independent round.

The proposed parcel service uses a queue that retries unacknowledged deliveries. In the
`parcels` diagram, revision 1, view `dispatch`, the success path is

| Message ID | From | To | Meaning |
| --- | --- | --- | --- |
| `save` | Worker | Store | Record a dispatch request |
| `saved` | Store | Worker | Confirm the commit |
| `ack` | Worker | Queue | Acknowledge delivery |

## Draft entry R1 — Duplicate dispatch request

- **Observation** — The worker acknowledges after the store confirms success. Target the interval from `saved` to `ack`, in `parcels/dispatch`.
- **Hypothesis** — If the worker stops in that interval, redelivery could create a second request for the same parcel. A customer might receive two shipments.
- **Evidence** — Revision 1 shows the order. It says nothing about duplicate detection. A failed write is a different branch. No recovery test has been run.
- **Estimates and decision** — No participant notes, estimates, priority, owner or decision are available.
- **Proposed check** — Stop a test worker after commit, restart it and redeliver the same event. Expect one dispatch request and eventual acknowledgement. Inspect both the store and queue.
- **Possible response** — If duplicates are possible, consider enforcing uniqueness by event ID. Repeat the check after the change and check that distinct events still succeed.

An earlier message can change the displayed numbers without changing this interval.
If `ack` moves before the commit, reopen the analysis. A lost request becomes a different question.
If the group later dismisses R1 for a tested configuration, retain the reason, run reference and the configuration change that would require another check.
