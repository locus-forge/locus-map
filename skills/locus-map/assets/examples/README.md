# Forecast Runner C4 scene example

Copy [c4-role-zoned.mjs](c4-role-zoned/c4-role-zoned.mjs) and [forecast-runner-contract.json](c4-role-zoned/forecast-runner-contract.json) into a temporary directory before building so topic publication leaves the shipped example untouched.

```bash
# requires Node.js >= 22.16, an installed Chromium browser, and loopback access
MAP_BIN='locus-map'  # 'locus-map' or './scripts/locus-map.mjs' in a locus-map checkout
MAP_ROOT="$("$MAP_BIN" doctor --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).productRoot))')"
tmp="$(mktemp -d)"
cp -R "$MAP_ROOT/skills/locus-map/assets/examples/c4-role-zoned" "$tmp/c4-role-zoned"
"$MAP_BIN" build --source "$tmp/c4-role-zoned/c4-role-zoned.mjs" --out-dir "$tmp/build" --reading-png
```

- Check `$tmp/build/check.json` for `status: "draft"`, `claims: "unverified"`, `render: "passed"`, `readingMode: "interactive"`, and zero failed `checks[]` rows.
- Inspect `$tmp/build/c4-role-zoned.png` for role zoning (`Analyst` above the container boundary, external service and caller on opposite sides, both Parquet stores below) and `$tmp/build/c4-role-zoned.reading.png` at 100% scale.
- Open `$tmp/c4-role-zoned/c4-role-zoned.locus-map.json` with `"$MAP_BIN" view "$tmp/c4-role-zoned"` to verify card and arrow Inspector notes and `forecast-runner-contract.json` line citations.
- Remove `$tmp` when finished (`rm -rf "$tmp"`).
