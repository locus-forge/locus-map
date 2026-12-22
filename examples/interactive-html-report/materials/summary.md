# Experiment Evaluation Summary

This example demonstrates attaching a **self-contained interactive HTML report** (`materials/experiment-report.html`) to a Locus Map card using `{ original: 'materials/experiment-report.html' }`.

## Highlights

- **Lazy loading:** Clicking **Evaluation Dashboard** opens this lightweight Inspector immediately without parsing heavy report scripts.
- **Sandboxed floating preview:** Clicking **Preview HTML** mounts `<iframe sandbox="allow-scripts">` served from the viewer's own port under `/html-frame/<slug>/<path>?t=<hmac>` with `connect-src 'none'` and opaque origin `null`.
- **Browser tab:** Clicking **Open in browser ↗** opens the zero-JS wrapper shell at `/html/<slug>/<path>?t=<hmac>`, which isolates the same `/html-frame/` report inside a fullscreen sandboxed iframe with `frame-src` protection.

## Key metrics (Baseline vs Candidate v4)

| Metric | Baseline v3 | Candidate v4 | Delta |
| --- | --- | --- | --- |
| Macro F1 | 0.842 | 0.891 | +0.049 |
| Precision @ 90% recall | 0.785 | 0.854 | +0.069 |
| p95 Latency (ms) | 46.2 | 38.7 | -7.5 ms |
