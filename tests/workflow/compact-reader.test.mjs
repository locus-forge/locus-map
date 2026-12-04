/** Synthetic supported tool shapes. No native execution, model vision, or context attestation. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  inspectReaderCall,
  readerPreflightDecision,
  applyReaderObservation,
} from '../../scripts/lib/workflow/compact-reader.mjs';
import { compactReaderFiles } from '../../scripts/lib/workflow/compact-handoff.mjs';
import { accepted } from './fixtures.mjs';
import { compactInput } from './compact-fixtures.mjs';
const ref = {
  runId: 'synthetic-reader',
  artifactId: 'transcript',
  name: 'test-transcript',
  sha256: 'not-native-proof',
};
function fixture(surfaces = ['interactive-bundle']) {
  const input = compactInput(),
    packet = structuredClone(accepted);
  input.delivery = { ...input.delivery, surfaces };
  packet.request.delivery = structuredClone(input.delivery);
  const state = {
    route: { revision: 1, outputCorrections: 0 },
    packet,
    reader: {
      answers: packet.readerTasks.map((task) => ({
        taskId: task.id,
        answer: 'Synthetic first answer.',
        viewport: input.delivery.viewport,
        zoom: 1,
        viewIds: [packet.projection.views[0].id],
        usedSurfaces: surfaces,
        assistance: [],
        uncertainty: '',
      })),
    },
  };
  const context = {
    projectRoot: input.projectRoot,
    inputRef: { ...ref, name: 'run-input.json' },
    label: 'p1-reader',
    unitId: '',
  };
  const call = {
    callId: 'call-0004',
    childSessionId: 'reader-session',
    end: { transcriptArtifact: ref },
    spent: { toolCalls: 30 },
    transcript: [{ type: 'session', version: 3, id: 'reader-session' }],
  };
  return {
    native: { input, runId: ref.runId },
    state,
    call,
    context,
    files: compactReaderFiles(input, state, call.callId),
  };
}
function tool(
  f,
  name,
  args,
  content = [{ type: 'text', text: 'Observed synthetic output.' }],
  error = false,
) {
  const id = 'tool-' + f.call.transcript.length;
  f.call.transcript.push(
    {
      type: 'message',
      message: { role: 'assistant', content: [{ type: 'toolCall', id, name, arguments: args }] },
    },
    {
      type: 'message',
      message: { role: 'toolResult', toolName: name, toolCallId: id, isError: error, content },
    },
  );
}
function inspect(f) {
  return inspectReaderCall(f.native, f.state, f.call, f.context, f.files);
}
test('public-only observations retain unknown context and the exact requested surface gap', () => {
  const f = fixture();
  tool(f, 'read', { path: f.files.publicFiles.questionsPath });
  const result = inspect(f);
  assert.equal(result.capability.usable, true);
  assert.equal(result.capability.initialContext.verified, false);
  assert.deepEqual(
    result.capability.surfaces.map((row) => [row.surface, row.verified]),
    [['interactive-bundle', false]],
  );
  assert.equal(result.evidence.complete, false);
  assert.deepEqual(result.evidence.answers, f.state.reader.answers);
});
for (const [name, method, args] of [
  ['private packet', 'read', { path: '/private/calls/call-0001/packet.json' }],
  ['previous answers', 'read', { path: '/private/previous/answers.json' }],
  ['arbitrary shell', 'bash', { command: 'cat /private/key.json' }],
  ['editing', 'edit', { path: '/public/questions.json', oldText: 'x', newText: 'y' }],
  ['unknown browser', 'browser', { url: 'http://127.0.0.1/example' }],
])
  test(`reader observations become unusable after ${name}`, () => {
    const f = fixture();
    tool(f, method, args);
    const result = inspect(f);
    assert.equal(result.capability.usable, false);
    assert.equal(result.capability.contaminated, true);
    assert.equal(result.evidence, null);
  });
test('even the public bundle JSON is not an interactive reading surface', () => {
  const f = fixture();
  tool(f, 'read', { path: f.files.publicFiles.documentPath });
  assert.equal(inspect(f).capability.violations[0].code, 'reader-forbidden-read');
});
test('all actual public image reads provide a separate positive surface observation', () => {
  const f = fixture(['static-images']);
  for (const image of f.files.publicFiles.images)
    tool(f, 'read', { path: image.path }, [
      { type: 'text', text: 'Read image file [image/png]' },
      { type: 'image', data: 'c3ludGhldGlj', mimeType: 'image/png' },
    ]);
  const result = inspect(f);
  assert.equal(result.capability.surfaces[0].verified, true);
  assert.equal(result.capability.observedAccessComplete, true);
  assert.equal(result.capability.initialContext.verified, false);
  assert.equal(result.capability.complete, false);
  assert.equal(result.evidence.complete, false);
});
test('text-only, failed, missing and unknown tool-result shapes never prove image access', () => {
  for (const mode of ['text', 'failed', 'missing', 'unknown']) {
    const f = fixture(['static-images']);
    if (mode !== 'missing')
      for (const image of f.files.publicFiles.images)
        tool(
          f,
          'read',
          { path: image.path },
          [{ type: 'text', text: 'Image not supplied.' }],
          mode === 'failed',
        );
    if (mode === 'unknown')
      f.call.transcript.push({
        type: 'message',
        message: { role: 'toolResult', toolName: 'read', toolCallId: 'absent', content: [] },
      });
    const result = inspect(f);
    assert.equal(result.capability.observedAccessComplete, false, mode);
    if (mode === 'failed' || mode === 'unknown') assert.equal(result.evidence, null, mode);
  }
});
test('preflight preserves distinct initial-context and every requested-surface reason', () => {
  const result = readerPreflightDecision({ surfaces: ['interactive-bundle', 'static-images'] });
  assert.equal(result.reason, 'reader_capability_gap');
  assert.deepEqual(
    result.gaps.map((row) => row.id),
    ['reader-initial-context', 'reader-surface-interactive-bundle', 'reader-surface-static-images'],
  );
});

test('reader observations retain the actual earlier prepare refusal and no subject answers', () => {
  const f = fixture();
  const gaps = [{ id: 'prepare-refused', owner: 'reader', reason: 'Actual prerequisite error.' }];
  const blocked = {
    ...f.state,
    reader: null,
    route: { ...f.state.route, status: 'incomplete', reason: 'stage_blocked', gaps },
  };
  const observed = inspectReaderCall(f.native, blocked, f.call, f.context, f.files);
  const result = applyReaderObservation(blocked, observed);
  assert.equal(result.route.reason, 'stage_blocked');
  assert.deepEqual(result.route.gaps, gaps);
  assert.equal(result.reader, null);
  assert.equal(result.packet.evidence.reader, null);
});
test('a running reader route still reports unknown context rather than accepting a positive answer', () => {
  const f = fixture();
  const running = { ...f.state, route: { ...f.state.route, status: 'running', reason: '', gaps: [] } };
  const observed = inspectReaderCall(f.native, running, f.call, f.context, f.files);
  const result = applyReaderObservation(running, observed);
  assert.equal(result.route.reason, 'reader_capability_gap');
  assert.equal(result.route.status, 'incomplete');
  assert.equal(result.packet.evidence.reader.complete, false);
});

test('v5 reader cannot edit its assigned first-answer proposal', () => {
  const f = fixture();
  f.native.input.schemaVersion = 5;
  tool(f, 'edit', { path: f.files.proposalPath, edits: [{ oldText: 'first', newText: 'revised' }] });
  assert.equal(inspect(f).capability.usable, false);
  assert.equal(inspect(f).evidence, null);
});
