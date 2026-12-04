import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { compactDuties, currentCompactInstructions } from '../../scripts/lib/workflow/compact-instructions.mjs';

// LM-128: in the sixth LM-42 trial the researcher searched declared methods with rg, and the next
// prepare refused the whole handoff. Writing roles must be told to read with read and never to search.
const searchTool = /\b(?:rg|grep|find|ls)\b/u;
const sentences = (text) => text.split(/(?<=[.!?])\s+/u);
const skill = readFileSync(new URL('../../skills/locus-map-research/SKILL.md', import.meta.url), 'utf8');

test('every writing role forbids search commands and names read as the way to reach a definition', () => {
  const { roles } = currentCompactInstructions();
  for (const duty of compactDuties.filter((item) => item !== 'reader')) {
    const mentions = sentences(roles[duty]).filter((item) => searchTool.test(item));
    assert.ok(mentions.length > 0, duty);
    for (const sentence of mentions) assert.match(sentence, /\b(?:never|refuses)\b/iu, `${duty}: ${sentence}`);
    assert.match(roles[duty], /only with read/u, duty);
  }
});

test('method pointers to the admission implementation say to read it, not to search it', () => {
  const { roles } = currentCompactInstructions();
  for (const duty of compactDuties) {
    for (const sentence of sentences(roles[duty]).filter((item) => item.includes('admission-body.js')))
      assert.match(sentence, /read it with read/u, `${duty}: ${sentence}`);
  }
  const pointer = skill.slice(skill.indexOf('For a concrete admission question'));
  assert.match(pointer.slice(0, 900), /with `read` by offset[^]*refuses a handoff that used search or listing commands/u);
});
