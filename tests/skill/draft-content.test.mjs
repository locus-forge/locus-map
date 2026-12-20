import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL('../../skills/' + path, import.meta.url), 'utf8');

test('local and delegated design previews reach the same empty sketch brief', async () => {
  const draft = await read('locus-map-draft/SKILL.md');
  const checkpoint = await read('locus-map/references/03-preview/component-checkpoint.md');
  const guide = await read('locus-map-draft/references/divergence-and-formats.md');
  for (const path of [draft, checkpoint]) {
    assert.ok(path.includes('references/divergence-and-formats.md'));
    assert.doesNotMatch(path, /real (Draw )?specimen|concrete example|fill with project data/i);
  }
  // Inspect the text an executor receives in isolation, including what the coordinator supplies.
  const brief = guide.match(/```markdown\n([\s\S]*?)\n```/u)?.[1];
  assert.ok(brief);
  for (const field of ['Directory name', 'What this directory contains', 'Stage name', 'What to check at this stage', 'Result of this stage']) {
    assert.ok(brief.includes('[' + field + ']'), field);
  }
  assert.match(brief, /Design sketch.*reader's language/);
  assert.match(brief, /Do not add real or invented/);
  assert.ok(brief.includes('UNIT_AND_FIELDS'));
  assert.match(brief, /growth axis/);
  assert.match(guide, /indented file list/i);
  assert.match(guide, /left-to-right tree/i);
  assert.doesNotMatch(brief, /VERBATIM_REQUEST|MUST_SHOW|PROJECT_DATA|\[TBD\]/);
});

test('the final author gets an independent outline and reconciles delivery against it', async () => {
  const handoff = await read('locus-map-draft/assets/chosen-direction.md');
  for (const field of ['VARIANT_COUNT', 'EMPTY_SAMPLE_COUNT', 'SELECTED_STYLE', 'VISUAL_DIRECTION_ONLY', 'UNIT_AND_FIELDS', 'READ_AND_REPEAT', 'STRUCTURE']) {
    assert.ok(handoff.includes(field));
  }
  for (const path of ['SKILL.md', 'references/03-preview/component-checkpoint.md', 'references/04-author/diagram-plan.md']) {
    assert.ok((await read('locus-map/' + path)).includes('grounding.md#show-the-full-breakdown'), path);
  }
  const author = await read('locus-map/references/04-author/grounding.md');
  const prompt = author.split('## Show the full breakdown')[1].split('\n## ')[0]
    .split('\n').filter(line => line.startsWith('>')).join(' ');
  for (const term of ['items and subitems', 'produce', 'alternatives', 'dependencies', 'parallel work', 'outside',
    'before placement', 'gaps', 'check the finished diagram', 'extend the canvas', 'field by field', 'reading direction']) assert.ok(prompt.includes(term), term);
  const record = await read('locus-map/assets/artifact-handoff.md');
  assert.ok(record.includes('Coverage check:'));
});
