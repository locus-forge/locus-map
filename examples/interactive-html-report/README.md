# Interactive HTML Report Example

This example demonstrates attaching a self-contained single-file interactive HTML report (`materials/experiment-report.html`) to a Locus Map diagram node.

## Build and open locally

```sh
# Build the portable map bundle next to the source module
node scripts/locus-map.mjs build --source examples/interactive-html-report/interactive-html-report.mjs --source-root .

# Open the topic in the local viewer (single-port sandboxed HTML under /html/)
node scripts/locus-map.mjs view examples/interactive-html-report --source-root . --read-only
```

Select **Evaluation Dashboard** on the canvas, then click **Preview HTML** to render the interactive dashboard in a sandboxed floating window (`<iframe sandbox="allow-scripts">` with opaque origin and `connect-src 'none'`), or click **Open in browser ↗** to open it in a new browser tab.
