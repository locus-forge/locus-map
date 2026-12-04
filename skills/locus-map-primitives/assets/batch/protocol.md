---
kind: protocol
---

# Batch acceptance protocol

The caller supplies rows and a storage callback. Each row must have a sample date
and an ID. Keep the first eligible row for each ID in input order. A row rejected
for a missing date does not reserve its ID.

## What reaches storage

Call the storage callback once with the accepted rows, including an empty array
when every row was rejected. The comparison report records a four-row example.
