import { repositoryEnv } from '../helpers/repository-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { accepted, inputFixture } from './fixtures.mjs';
import { projectionSourceIds } from '../../src/research/contract.js';
import { readSourceObservation } from '../../src/authoring/sourceEvidence.mjs';
import { auditSourceAccess } from '../../scripts/lib/workflow/compact-access.mjs';
import { compactSourceCommand } from '../../scripts/lib/workflow/compact-prompts.mjs';
const exec = promisify(execFile);
async function fixture(t) {
  const root = await mkdtemp(resolve(tmpdir(), 'map-source-observation-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const env = repositoryEnv();
  const git = async (...args) => (await exec('git', args, { cwd: root, env })).stdout.trim();
  await git('init', '-q');
  await git('config', 'user.name', 'Fixture');
  await git('config', 'user.email', 'fixture@example.invalid');
  const packet = structuredClone(accepted);
  for (const source of packet.sources) {
    const path = resolve(root, source.path);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(
      path,
      Array.from({ length: Math.max(250, source.lines.end) }, (_, i) => `Synthetic fixture source line ${i + 1}.`).join(
        '\n',
      ) + '\n',
    );
  }
  await git('add', '.');
  await git('commit', '-qm', 'source-read fixture');
  const revision = await git('rev-parse', 'HEAD');
  packet.sources = packet.sources.map((row) => ({ ...row, revision }));
  const input = { ...inputFixture(), schemaVersion: 4, researchMode: 'single', unitConcurrency: 1 };
  input.sources = [{ ...input.sources[0], root, revision }];
  const context = {
    projectRoot: input.projectRoot,
    inputRef: { runId: 'synthetic', artifactId: 'input', name: 'input', sha256: 'not-native-evidence' },
    label: 'p1-sourceReviewer',
    unitId: '',
  };
  const transcript = [{ type: 'session', version: 3, id: 'synthetic-reader' }];
  for (const source of packet.sources.filter((row) => projectionSourceIds(packet).includes(row.id))) {
    let start = source.lines.start;
    while (start !== null) {
      const observation = await readSourceObservation(input.sources, packet.sources, {
        kind: 'excerpt',
        sourceId: source.id,
        start,
      });
      const id = 'tool-' + transcript.length;
      transcript.push({
        type: 'message',
        message: {
          role: 'assistant',
          content: [
            {
              type: 'toolCall',
              id,
              name: 'bash',
              arguments: { command: compactSourceCommand(input, context, observation.request) },
            },
          ],
        },
      });
      transcript.push({
        type: 'message',
        message: {
          role: 'toolResult',
          toolCallId: id,
          toolName: 'bash',
          isError: false,
          content: [{ type: 'text', text: JSON.stringify(observation) }],
        },
      });
      start = observation.nextStart;
    }
  }
  const call = {
    callId: 'synthetic-source-review',
    childSessionId: 'synthetic-reader',
    end: { transcriptArtifact: context.inputRef },
    transcript,
    spent: { toolCalls: (transcript.length - 1) / 2 },
  };
  return { native: { runId: 'synthetic', input }, state: { packet }, call, context };
}
test('synthetic transcript normalization matches real local blob observations; it is not native execution', async (t) => {
  const x = await fixture(t);
  const audit = await auditSourceAccess(x.native, x.state, x.call, x.context);
  assert.equal(audit.evidence.complete, true);
  assert.deepEqual(audit.evidence.checkedSourceIds.sort(), projectionSourceIds(x.state.packet).sort());
  assert.ok(audit.bytes > 0);
});
for (const [name, mutate, expected] of [
  [
    'different text',
    (x) => {
      const result = x.call.transcript[2].message;
      const value = JSON.parse(result.content[0].text);
      value.text += ' changed';
      result.content[0].text = JSON.stringify(value);
    },
    'SOURCE_RESULT_CHANGED',
  ],
  [
    'truncated output',
    (x) => {
      x.call.transcript[2].message.details = { truncation: { truncated: true } };
    },
    'SOURCE_READ_INCOMPLETE',
  ],
  [
    'shell composition',
    (x) => {
      x.call.transcript[1].message.content[0].arguments.command += ' && true';
    },
    'SOURCE_COMMAND',
  ],
  [
    'missing source range',
    (x) => {
      x.call.transcript.splice(1, 2);
    },
    'SOURCE_COVERAGE',
  ],
  [
    'orphan result',
    (x) => {
      x.call.transcript[2].message.toolCallId = 'unknown';
    },
    'TOOL_JOURNAL',
  ],
  [
    'unsupported source tool',
    (x) => {
      x.call.transcript[1].message.content[0].name = 'read';
      x.call.transcript[1].message.content[0].arguments = { path: '/unproven/source' };
      x.call.transcript[2].message.toolName = 'read';
    },
    'SOURCE_TOOL_UNSUPPORTED',
  ],
])
  test(`source access refuses ${name}`, async (t) => {
    const x = await fixture(t);
    mutate(x);
    await assert.rejects(auditSourceAccess(x.native, x.state, x.call, x.context), { code: expected });
  });
