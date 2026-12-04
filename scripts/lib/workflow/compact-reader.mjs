import { observedTools } from './native-calls.mjs';
import { compactCommand, compactQuote } from './compact-prompts.mjs';
import { readerEvidenceInputs } from '../../../src/research/contract.js';

/** Current installed ordinary Pi has no complete initial-context attestation. */
function contextObservation() {
  return {
    verified: false,
    profile: 'ordinary-pi-unattested-v1',
    reason: 'The installed ordinary Pi session does not attest its complete initial context.',
  };
}
export function readerPreflightDecision(delivery) {
  return {
    reason: 'reader_capability_gap',
    gaps: [
      { id: 'reader-initial-context', owner: 'reader', reason: contextObservation().reason },
      ...delivery.surfaces.map((surface) => ({
        id: 'reader-surface-' + surface,
        owner: 'reader',
        reason:
          surface === 'interactive-bundle'
            ? 'The installed ordinary Pi host has no supported observable browser tool for interactive-bundle.'
            : 'Static image access is not yet confirmed by a completed native tool transcript.',
      })),
    ],
  };
}

/** Observations may stop a running route, but never replace an earlier refusal. */
export function applyReaderObservation(state, inspected) {
  const access = inspected.capability;
  const next = {
    ...state,
    reader: access.usable ? state.reader : null,
    packet: { ...state.packet, evidence: { ...state.packet.evidence, reader: inspected.evidence } },
  };
  if (state.route.status !== 'running' || access.complete) return next;
  return {
    ...next,
    route: {
      ...state.route,
      status: 'incomplete',
      reason: access.usable ? 'reader_capability_gap' : 'reader_access_refused',
      gaps: access.usable
        ? readerPreflightDecision(state.packet.request.delivery).gaps
        : [
            {
              id: 'reader-access-refused',
              owner: 'reader',
              reason: 'Observed tools exceeded the public reader allowlist; answers are unusable.',
            },
          ],
    },
  };
}

/** Audits observed tools; this is not filesystem isolation or a claim of complete context. */
export function inspectReaderCall(native, state, call, context, files) {
  const violations = [],
    reads = [],
    seenImages = new Set();
  let pairs = [];
  try {
    pairs = observedTools(call);
  } catch (error) {
    violations.push({ code: 'reader-tool-journal-unsupported', reason: error.message });
  }
  const images = new Map(files.publicFiles.images.map((image) => [image.path, image]));
  const fixedCommands = [
    compactCommand(native.input, context, 'prepare'),
    compactCommand(native.input, context, 'reader-start'),
    compactCommand(native.input, context, 'finish') + ' --proposal ' + compactQuote(files.proposalPath),
  ];
  for (const { call: tool, result } of pairs) {
    if (tool.name === 'workflow_return') continue;
    if (
      tool.name === 'bash' &&
      Object.keys(tool.arguments).every((key) => ['command', 'timeout'].includes(key)) &&
      fixedCommands.includes(tool.arguments.command)
    )
      continue;
    if (
      tool.name === 'write' &&
      tool.arguments.path === files.proposalPath &&
      Object.keys(tool.arguments).every((key) => ['path', 'content'].includes(key))
    )
      continue;
    if (
      tool.name === 'read' &&
      Object.keys(tool.arguments).every((key) => ['path', 'offset', 'limit'].includes(key)) &&
      files.reads.includes(tool.arguments.path)
    ) {
      if (result.isError || result.details?.truncation?.truncated) {
        violations.push({ toolCallId: tool.id, code: 'reader-read-incomplete' });
        continue;
      }
      if (tool.arguments.path === files.publicFiles.questionsPath)
        reads.push({ artifactId: 'questions', toolCallId: tool.id });
      const image = images.get(tool.arguments.path);
      if (image) {
        const blocks = result.content ?? [];
        if (
          blocks.some(
            (block) =>
              block.type === 'image' &&
              typeof block.data === 'string' &&
              block.data.length > 0 &&
              ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(block.mimeType),
          )
        ) {
          seenImages.add(image.viewId);
          reads.push({ artifactId: 'image-' + image.viewId, toolCallId: tool.id });
        }
      }
      continue;
    }
    violations.push({
      toolCallId: tool.id,
      code: tool.name === 'read' ? 'reader-forbidden-read' : 'reader-unsupported-tool',
      tool: tool.name,
      ...(tool.name === 'read' ? { path: tool.arguments.path } : {}),
    });
  }
  const initialContext = contextObservation();
  const surfaces = native.input.delivery.surfaces.map((surface) => ({
    surface,
    verified:
      surface === 'static-images' &&
      files.publicFiles.images.length > 0 &&
      files.publicFiles.images.every((image) => seenImages.has(image.viewId)),
    reason:
      surface === 'interactive-bundle'
        ? 'unsupported-browser-tool'
        : files.publicFiles.images.every((image) => seenImages.has(image.viewId))
          ? 'observed-native-image-reads'
          : 'image-reads-incomplete',
  }));
  const usable = violations.length === 0,
    observedAccessComplete = usable && surfaces.every((surface) => surface.verified);
  const capability = {
    complete: observedAccessComplete && initialContext.verified,
    usable,
    contaminated: !usable,
    observedAccessComplete,
    initialContext,
    surfaces,
    violations,
  };
  const evidence =
    usable && state.reader
      ? {
          schemaVersion: 1,
          runId: native.runId,
          callId: call.callId,
          sessionId: call.childSessionId,
          transcriptRef: call.end.transcriptArtifact,
          complete: capability.complete,
          publicArtifactIds: [
            'document',
            'questions',
            ...files.publicFiles.images.map((image) => 'image-' + image.viewId),
          ],
          reads,
          inputs: readerEvidenceInputs(state.packet),
          answers: structuredClone(state.reader.answers),
        }
      : null;
  return { capability, evidence };
}
