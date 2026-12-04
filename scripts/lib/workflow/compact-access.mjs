import { observedTools } from './native-calls.mjs';
import { isDeepStrictEqual as equal } from 'node:util';
import { readSourceObservation, SOURCE_READ_BYTES } from '../../../src/authoring/sourceEvidence.mjs';
import { projectionSourceIds, researchStageInputs } from '../../../src/research/contract.js';
import { mapSourceReadLimit } from './route.mjs';
import { compactSourceCommand, compactCommand, compactQuote } from './compact-prompts.mjs';
import { compactMethodForRead } from './compact-methods.mjs';
const fail = (code, message) => {
  throw Object.assign(new Error(message), { code });
};
function sourceCoverage(source, reads) {
  const ranges = reads
    .filter((row) => row.sourceId === source.id)
    .map((row) => row.lines)
    .sort((a, b) => a.start - b.start);
  let next = source.lines.start;
  for (const range of ranges) {
    if (range.start > next) break;
    if (range.end >= next) next = range.end + 1;
  }
  return next > source.lines.end;
}
export async function auditSourceOperations(
  native,
  packet,
  call,
  context,
  { strict = false, allowedReads = [], proposalPath } = {},
) {
  const tools = observedTools(call),
    reads = [];
  let bytes = 0,
    operations = 0;
  const sourcePrefix =
    'node ' + compactQuote(native.input.productRoot + '/src/research/cli.mjs') + ' --workflow-context ';
  for (const { call: tool, result } of tools) {
    if (tool.name === 'workflow_return') continue;
    if (
      tool.name === 'read' &&
      Object.keys(tool.arguments).every((key) => ['path', 'offset', 'limit'].includes(key)) &&
      (allowedReads.includes(tool.arguments.path) ||
        allowedReads.includes(compactMethodForRead(native.input, call.stage, tool.arguments.path)?.path))
    )
      continue;
    if (tool.name === 'read')
      fail(
        'SOURCE_TOOL_UNSUPPORTED',
        'Every direct read must name an exact assigned handoff or instruction path; sources require canonical source-read.',
      );
    if (
      tool.name === 'write' &&
      proposalPath &&
      tool.arguments.path === proposalPath &&
      Object.keys(tool.arguments).every((key) => ['path', 'content'].includes(key))
    )
      continue;
    // Exact writer semantics are checked by auditCompactHandoff before source accounting.
    if (
      native.input.schemaVersion === 5 &&
      tool.name === 'edit' &&
      proposalPath &&
      tool.arguments.path === proposalPath
    )
      continue;
    if (
      tool.name !== 'bash' ||
      Object.keys(tool.arguments).some((key) => !['command', 'timeout'].includes(key))
    ) {
      if (strict)
        fail('SOURCE_TOOL_UNSUPPORTED', 'The source reviewer used an unsupported observable tool or path.');
      continue;
    }
    const command = tool.arguments.command;
    if (
      command === compactCommand(native.input, context, 'prepare') ||
      (proposalPath &&
        command ===
          compactCommand(native.input, context, 'finish') + ' --proposal ' + compactQuote(proposalPath))
    )
      continue;
    if (!strict && (typeof command !== 'string' || !command.startsWith(sourcePrefix))) continue;
    if (
      result.isError ||
      result.details?.truncation?.truncated ||
      result.content?.length !== 1 ||
      result.content[0].type !== 'text'
    )
      fail('SOURCE_READ_INCOMPLETE', 'A source observation failed or was truncated.');
    if (Buffer.byteLength(result.content[0].text) > SOURCE_READ_BYTES)
      fail('SOURCE_RESULT_CHANGED', 'A source response exceeds the interface byte limit.');
    let observation;
    try {
      observation = JSON.parse(result.content[0].text);
    } catch {
      fail('SOURCE_TOOL_UNSUPPORTED', 'The tool result is not a canonical source observation.');
    }
    if (command !== compactSourceCommand(native.input, context, observation.request))
      fail(
        'SOURCE_COMMAND',
        'Source reads must use one exact canonical operation without shell composition.',
      );
    const actual = await readSourceObservation(native.input.sources, packet.sources, observation.request);
    if (!equal(observation, actual))
      fail(
        'SOURCE_RESULT_CHANGED',
        'Observed source text or identity differs from the exact committed/copy input.',
      );
    bytes += Buffer.byteLength(result.content[0].text);
    operations++;
    if (actual.request.kind !== 'excerpt') continue;
    for (const source of packet.sources) {
      const identity = source.type === 'repository' ? source.repository : source.path;
      if (
        source.type !== actual.scope.type ||
        identity !== actual.scope.identity ||
        source.revision !== actual.scope.revision ||
        source.path !== actual.path
      )
        continue;
      const start = Math.max(source.lines.start, actual.lines.start),
        end = Math.min(source.lines.end, actual.lines.end);
      if (start <= end)
        reads.push({
          sourceId: source.id,
          revision: source.revision,
          path: source.path,
          lines: { start, end },
          toolCallId: tool.id,
        });
    }
  }
  const bounds = mapSourceReadLimit(native.input);
  if (
    bytes > bounds.perChild ||
    operations > call.spent.toolCalls ||
    operations > native.input.childLimits.maxToolCalls
  )
    fail('SOURCE_READ_BUDGET', 'Observed source bytes exceed the applied child allowance.');
  return { reads, bytes, operations };
}
export async function auditSourceAccess(native, state, call, context, options = {}) {
  const observed =
    options.observations ??
    (await auditSourceOperations(native, state.packet, call, context, { ...options, strict: true }));
  const checkedSourceIds = state.packet.sources
    .filter((source) => sourceCoverage(source, observed.reads))
    .map((source) => source.id);
  const required = projectionSourceIds(state.packet),
    missing = required.filter((id) => !checkedSourceIds.includes(id));
  if (missing.length)
    fail('SOURCE_COVERAGE', 'Required source ranges were not actually returned: ' + missing.join(', '));
  return {
    evidence: {
      schemaVersion: 1,
      runId: native.runId,
      callId: call.callId,
      sessionId: call.childSessionId,
      transcriptRef: call.end.transcriptArtifact,
      complete: true,
      inputs: researchStageInputs(state.packet, 'R7'),
      checkedSourceIds,
      reads: observed.reads,
    },
    bytes: observed.bytes,
    operations: observed.operations,
  };
}
