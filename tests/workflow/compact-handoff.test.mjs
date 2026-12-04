import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compactNativeFixture } from './compact-native-fixture.mjs';
import { readCompactNative } from '../../scripts/lib/workflow/compact-native-evidence.mjs';
import {
  auditCompactHandoff,
  compactCallReads,
  compactPublicFiles,
} from '../../scripts/lib/workflow/compact-handoff.mjs';
import { resolve } from 'node:path';
import { buildAcceptedPacket, fixtureRevision } from '../research/fixtures.mjs';
import { startCompactAdmission } from '../../scripts/lib/workflow/compact-admission.mjs';
import { contract } from './fixtures.mjs';
import { compactCommand } from '../../scripts/lib/workflow/compact-prompts.mjs';
async function assigned(t, options) {
  const fixture = await compactNativeFixture(options);
  t.after(fixture.dispose);
  const native = await readCompactNative(
    { projectRoot: fixture.projectRoot, runId: fixture.runId, terminalRequired: true },
    contract,
  );
  return {
    fixture,
    native,
    call: native.calls[0],
    state: startCompactAdmission(contract),
    context: { projectRoot: fixture.projectRoot, inputRef: fixture.inputRef, label: 'p1-research', unitId: '' },
  };
}
const audit = (f) => auditCompactHandoff(f.native, f.state, f.call, f.context);
test('author handoff permits every own successful build report and PNG and refuses other paths', async t => {
  const f = await assigned(t);
  f.state.route.stage = 'authorBuild';
  f.state.packet = buildAcceptedPacket(contract, fixtureRevision);
  const attempt = resolve(f.native.input.artifactRoot, 'r1-o0');
  const operations = [];
  for (const number of ['01', '02']) {
    const directory = resolve(attempt, 'builds', number);
    const value = { authorPath: resolve(attempt, 'author/map.mjs'),
      buildPath: resolve(directory, 'build.json'), bundlePath: resolve(directory, 'map.locus-map.json') };
    operations.push(['bash', { command: compactCommand(f.native.input, f.context, 'build') }, JSON.stringify(value)]);
    for (const name of ['build.json', 'metrics.json', 'layout-diagnostics.json', 'saved-vs-built.json',
      ...f.state.packet.projection.views.map(view => 'images/' + view.id + '.png')])
      operations.push(['read', { path: resolve(directory, name) }, 'Own build output.']);
  }
  const rows = operations.flatMap(([name, args, text], index) => [
    { type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id: 'build-work-' + index, name, arguments: args }] } },
    { type: 'message', message: { role: 'toolResult', toolCallId: 'build-work-' + index, toolName: name,
      isError: false, content: [{ type: 'text', text }] } },
  ]);
  const finish = f.call.transcript.findIndex(row => row.message?.content?.[0]?.id === 'finish-1');
  f.call.transcript.splice(finish, 0, ...rows);
  f.call.spent.toolCalls += operations.length;
  await audit(f);
  const read = rows.at(-2).message.content[0];
  for (const path of [resolve(attempt, 'builds/03/build.json'), resolve(attempt, '../r1-o1/builds/01/build.json'),
    resolve(attempt, 'builds/02/private/answer-key.json'), '/private/foreign.png']) {
    read.arguments.path = path;
    await assert.rejects(audit(f), { code: 'COMPACT_HANDOFF_TOOL' });
  }
});
test('assigned build and public image paths cannot escape their own images directory', () => {
  const input = { schemaVersion: 4, artifactRoot: '/tmp/map-attempts', productRoot: '/tmp/product' };
  const state = {
    route: { stage: 'authorBuild', revision: 1, outputCorrections: 0 },
    packet: buildAcceptedPacket(contract, fixtureRevision),
  };
  const builds = [{ buildPath: resolve(input.artifactRoot, 'r1-o0/builds/01/build.json') }];
  state.packet.request.delivery.surfaces = ['static-images'];
  for (const id of ['../../../../private/secret', '/private/secret', 'subdirectory/image']) {
    state.packet.projection.views[0].id = id;
    assert.throws(() => compactCallReads(input, 'call-1', state, builds), { code: 'HANDOFF_IMAGE_PATH' });
    assert.throws(() => compactPublicFiles(input, state), { code: 'HANDOFF_IMAGE_PATH' });
  }
  state.packet.projection.views[0].id = 'A0._:-';
  const files = compactPublicFiles(input, state);
  assert.ok(files.images[0].path.endsWith('/public/images/A0._:-.png'));
  const reads = compactCallReads(input, 'call-1', state, builds);
  assert.ok(reads.includes(resolve(input.artifactRoot, 'r1-o0/builds/01/images/A0._:-.png')));
});
test('the handoff admits complete explicit line continuation without silently omitting the tail', async (t) => {
  const f = await assigned(t),
    child = f.fixture.children[0];
  const text = await readFile(child.responsePath, 'utf8'),
    lines = text.split('\n');
  const index = f.call.transcript.findIndex((r) => r.message?.toolCallId === 'read-1') - 1;
  const reads = [];
  for (let start = 1; start <= lines.length; start += 20) {
    const end = Math.min(start + 19, lines.length),
      id = `chunk-${start}`;
    const content =
      lines.slice(start - 1, end).join('\n') +
      (end < lines.length ? `\n\n[${lines.length - end} more lines in file. Use offset=${end + 1} to continue.]` : '');
    reads.push(
      {
        type: 'message',
        message: {
          role: 'assistant',
          content: [
            { type: 'toolCall', id, name: 'read', arguments: { path: child.responsePath, offset: start, limit: 20 } },
          ],
        },
      },
      {
        type: 'message',
        message: {
          role: 'toolResult',
          toolCallId: id,
          toolName: 'read',
          isError: false,
          content: [{ type: 'text', text: content }],
        },
      },
    );
  }
  f.call.transcript.splice(index, 2, ...reads);
  f.call.spent.toolCalls = 4 + reads.length / 2;
  await audit(f);
  f.call.transcript.splice(index + reads.length - 2, 2);
  await assert.rejects(audit(f), { code: 'COMPACT_HANDOFF' });
});
test('an observed SDK truncation requires complete exact subsequent ranges', async (t) => {
  const f = await assigned(t),
    child = f.fixture.children[0];
  const text = await readFile(child.responsePath, 'utf8'),
    lines = text.split('\n'),
    count = 10;
  const pairIndex = f.call.transcript.findIndex((r) => r.message?.toolCallId === 'read-1') - 1;
  const first = f.call.transcript[pairIndex + 1].message;
  const content = lines.slice(0, count).join('\n');
  first.content[0].text = `${content}\n\n[Showing lines 1-${count} of ${lines.length} (50.0KB limit). Use offset=${count + 1} to continue.]`;
  first.details = {
    truncation: { truncated: true, firstLineExceedsLimit: false, truncatedBy: 'bytes', outputLines: count, content },
  };
  f.call.transcript.splice(
    pairIndex + 2,
    0,
    {
      type: 'message',
      message: {
        role: 'assistant',
        content: [
          { type: 'toolCall', id: 'rest', name: 'read', arguments: { path: child.responsePath, offset: count + 1 } },
        ],
      },
    },
    {
      type: 'message',
      message: {
        role: 'toolResult',
        toolCallId: 'rest',
        toolName: 'read',
        isError: false,
        content: [{ type: 'text', text: lines.slice(count).join('\n') }],
      },
    },
  );
  f.call.spent.toolCalls++;
  await audit(f);
  first.content[0].text = content;
  await assert.rejects(audit(f), { code: 'HANDOFF_READ' });
});
test('same-session format correction remains distinct from a new physical attempt', async (t) => {
  const f = await assigned(t);
  const index = f.call.transcript.findIndex((r) => r.message?.toolCallId === 'return-1') - 1;
  const args = { wrong: true };
  f.call.transcript.splice(
    index,
    0,
    {
      type: 'message',
      message: {
        role: 'assistant',
        content: [{ type: 'toolCall', id: 'format-rejected', name: 'workflow_return', arguments: args }],
      },
    },
    {
      type: 'message',
      message: {
        role: 'toolResult',
        toolCallId: 'format-rejected',
        toolName: 'workflow_return',
        isError: true,
        content: [{ type: 'text', text: 'Rejected: expected value.' }],
      },
    },
  );
  f.call.receipt.rawTurns.splice(-1, 0, {
    calls: [{ callId: 'format-rejected', arguments: JSON.stringify(args), validation: 'rejected' }],
  });
  f.call.spent.toolCalls++;
  await audit(f);
  f.call.receipt.rawTurns.at(-2).calls[0].validation = 'accepted';
  await assert.rejects(audit(f), { code: 'COMPACT_HANDOFF' });
});
test('a prepare refusal admits no dependent work or fabricated reason', async (t) => {
  const f = await assigned(t, { prepareRefused: true });
  await audit(f);
  f.call.value = structuredClone(f.call.value);
  f.call.value.proposal.gaps[0].reason = 'Invented';
  f.call.transcript.at(-2).message.content[0].arguments = { value: f.call.value };
  f.call.receipt.rawTurns.at(-1).calls[0].arguments = JSON.stringify({ value: f.call.value });
  await assert.rejects(audit(f), { code: 'COMPACT_HANDOFF' });
});
