import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { compactDuties, currentCompactInstructions } from '../../scripts/lib/workflow/compact-instructions.mjs';
import { parseRelationshipBody } from '../../src/contract/relationshipBody.js';

// LM-127: the W9 researcher followed an instruction that called <id> an allowed placeholder,
// and admission refused the proposal with INVALID_RELATION_BODY. Instructions and admission must agree.
const angled = [
  'Writes staging/<id>.locus-map.json.',
  'Materials are saved in .locus-map/<diagram>/.',
  'Run:\n\n```sh\nnode scripts/build-map.mjs --out-dir <out-dir>\n```',
];
const plain = [
  'Writes staging/DIAGRAM_ID.locus-map.json.',
  'Materials are saved in .locus-map/DIAGRAM_ID/.',
  'Run:\n\n```sh\nnode scripts/build-map.mjs --out-dir OUT_DIR\n```',
];
const tagShaped = /<\s*(?:\/?\s*[a-z][^>]*|![^>]*|\?[^>]*)>/iu;
const skillRoot = new URL('../../skills/locus-map-research/', import.meta.url);
const skillTexts = [
  ['SKILL.md', readFileSync(new URL('SKILL.md', skillRoot), 'utf8')],
  ...readdirSync(new URL('references/', skillRoot))
    .filter((name) => name.endsWith('.md'))
    .map((name) => [`references/${name}`, readFileSync(new URL(`references/${name}`, skillRoot), 'utf8')]),
];

const sentences = (text) => text.split(/(?<=[.!?])\s+/u);

test('relation bodies refuse angle-bracket placeholders, also inside a fenced block, and accept the plain form', () => {
  for (const body of angled) assert.match(parseRelationshipBody(body).error ?? '', /without HTML/u, body);
  for (const body of plain) assert.equal(parseRelationshipBody(body).error ?? null, null, body);
});

test('researcher-facing text shows an angle-bracket placeholder only to forbid it and name the plain form', () => {
  const { roles } = currentCompactInstructions();
  const texts = [...compactDuties.map((duty) => [`role ${duty}`, roles[duty]]), ...skillTexts];
  for (const [name, text] of texts) {
    for (const sentence of sentences(text).filter((item) => tagShaped.test(item))) {
      assert.match(sentence, /\b(?:never|must not)\b/iu, `${name}: ${sentence}`);
      assert.match(sentence, /DIAGRAM_ID|OUT_DIR/u, `${name}: ${sentence}`);
    }
  }
});

test('proposal writers are told to avoid angle-bracket placeholders and to keep verbatim input unchanged', () => {
  const { roles } = currentCompactInstructions();
  for (const duty of compactDuties.filter((item) => item !== 'reader')) {
    assert.ok(sentences(roles[duty]).some((item) => tagShaped.test(item)), duty);
    assert.match(roles[duty], /verbatim request[^.]*unchanged[^.]*gap/u, duty);
  }
});
