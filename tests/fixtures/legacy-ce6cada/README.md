# ce6cada saved-file compatibility fixtures

These 23 JSON files were generated once from commit
`ce6cadaee8a19e08744c56c05b87e57852ceaf0a` with a throwaway script named
`generate-ce6cada-fixtures.mjs`. The script ran from a temporary `git archive`
of that commit and imported its own `src/adapter`, `src/bundle`, and
`tests/adapter/helpers.js` modules.

For each `semantic`, `decision`, `component`, and `sequence` family, the script
created a bundle-v1 from the retained family fixture and ce6cada's deterministic
scene test double. It saved the unchanged scene, one whole-node move by
`(+12, +8)`, and the same `(+12, +8)` move applied to every card. It also used
ce6cada's `examples/self-map/model.json` and manually positioned
`examples/self-map/chain.json` to save the same three variants as complete
four-view chain-v3 files. Every generated file was reopened by ce6cada before it
was copied here.

The eight `long-*` fixtures were generated in a second throwaway ce6cada archive
run. Bundle-v1 uses the retained semantic and decision models; chain-v3 uses the
four-view self-map and its authored `positions`, changing only the selected
semantic or decision view. They cover a 239-character title and description in
both formats. Their scenes retain ce6cada's exact guide wrapping; the
compatibility test supplies two different line-break forms at runtime and
requires all four admission entry points to reject them.

The compatibility test reads these files directly. It does not invoke Git or
regenerate them.
