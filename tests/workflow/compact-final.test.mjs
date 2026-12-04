import test from 'node:test';
import assert from 'node:assert/strict';
import {
  researchStageInputs,
  readerEvidenceInputs,
  assessmentEvidenceInputs,
  validateAcceptedResearchPacket,
} from '../../src/research/contract.js';
import { admitCompactFinal, materializeAssessmentEvidence } from '../../scripts/lib/workflow/compact-final.mjs';
import { accepted, contract } from './fixtures.mjs';
// These are pure policy fixtures, not native execution or host-context attestations.
const header = (callId) => ({
  schemaVersion: 1,
  runId: 'synthetic-policy',
  callId,
  sessionId: 'synthetic-' + callId,
  transcriptRef: {
    runId: 'synthetic-policy',
    artifactId: callId,
    name: 'synthetic-transcript',
    sha256: 'not-a-real-native-reference',
  },
  complete: true,
});
function fixture() {
  const packet = structuredClone(accepted);
  packet.evidence.sourceReview = {
    ...header('source-review'),
    inputs: researchStageInputs(packet, 'R7'),
    checkedSourceIds: packet.sources.map((row) => row.id),
    reads: packet.sources.map((row) => ({
      sourceId: row.id,
      revision: row.revision,
      path: row.path,
      lines: row.lines,
      toolCallId: 'source-' + row.id,
    })),
  };
  packet.evidence.reader = {
    ...header('reader'),
    publicArtifactIds: ['public-document'],
    reads: [{ artifactId: 'public-document', toolCallId: 'read-public' }],
    inputs: readerEvidenceInputs(packet),
    answers: packet.readerTasks.map((task) => ({
      taskId: task.id,
      answer: 'Synthetic policy answer.',
      viewport: packet.request.delivery.viewport,
      zoom: 1,
      viewIds: [packet.projection.views[0].id],
      usedSurfaces: packet.request.delivery.surfaces,
      assistance: [],
      uncertainty: '',
    })),
  };
  packet.evidence.assessment = {
    ...header('assessor'),
    readerCallId: 'reader',
    inputs: assessmentEvidenceInputs(packet),
    results: packet.readerTasks.map((task) => ({
      taskId: task.id,
      correct: true,
      misconceptions: [],
      reason: 'Synthetic policy judgment.',
    })),
    status: 'accepted',
    findings: [],
  };
  return {
    packet,
    proof: {
      buildVerified: true,
      sourceCallId: 'source-review',
      sourceAccessComplete: true,
      readerCallId: 'reader',
      observedReaderAccessComplete: true,
      initialReaderContextVerified: true,
      requestedSurfaceVerified: true,
      assessorCallId: 'assessor',
      authorCallIds: ['research-author', 'map-author'],
      distinctNativeSessions: true,
    },
  };
}
test('pure final policy can accept complete compatible evidence; it is not a live positive run', () => {
  const { packet, proof } = fixture();
  assert.equal(validateAcceptedResearchPacket(contract, packet).valid, true);
  assert.deepEqual(admitCompactFinal(contract, packet, proof), {
    accepted: true,
    status: 'accepted',
    missingEvidence: [],
  });
});
for (const [name, change] of [
  [
    'null source',
    ({ packet }) => {
      packet.evidence.sourceReview = null;
    },
  ],
  [
    'incomplete source',
    ({ packet }) => {
      packet.evidence.sourceReview.complete = false;
    },
  ],
  [
    'missing initial context',
    ({ proof }) => {
      proof.initialReaderContextVerified = false;
    },
  ],
  [
    'unknown requested surface',
    ({ proof }) => {
      proof.requestedSurfaceVerified = false;
    },
  ],
  [
    'incomplete reader',
    ({ packet }) => {
      packet.evidence.reader.complete = false;
    },
  ],
  [
    'blank first answer',
    ({ packet }) => {
      packet.evidence.reader.answers[0].answer = ' ';
      packet.evidence.assessment.inputs = assessmentEvidenceInputs(packet);
    },
  ],
  [
    'nonaccepted assessment',
    ({ packet }) => {
      packet.evidence.assessment.status = 'blocked';
    },
  ],
  [
    'incomplete assessment',
    ({ packet }) => {
      packet.evidence.assessment.complete = false;
    },
  ],
  [
    'wrong answer',
    ({ packet }) => {
      packet.evidence.assessment.results[0].correct = false;
    },
  ],
  [
    'misconception',
    ({ packet }) => {
      packet.evidence.assessment.results[0].misconceptions = ['Synthetic wrong claim'];
    },
  ],
  [
    'foreign source call',
    ({ proof }) => {
      proof.sourceCallId = 'another-call';
    },
  ],
  [
    'author acts as reader',
    ({ proof }) => {
      proof.authorCallIds.push('reader');
    },
  ],
  [
    'unproven native sessions',
    ({ proof }) => {
      proof.distinctNativeSessions = false;
    },
  ],
  [
    'changed answer after assessment',
    ({ packet }) => {
      packet.evidence.reader.answers[0].answer = 'A changed first answer';
    },
  ],
])
  test(`final policy refuses ${name}`, () => {
    const data = fixture();
    change(data);
    assert.equal(admitCompactFinal(contract, data.packet, data.proof).accepted, false);
  });

test('malformed packet refuses before reading evidence slots', () => {
  for (const packet of [null, {}, { evidence: null }])
    assert.deepEqual(admitCompactFinal(contract, packet, {}), {
      accepted: false,
      status: 'incomplete',
      missingEvidence: ['accepted-research'],
    });
});

test('production assessment materialization binds audited call to unchanged answers and key', () => {
  const { packet } = fixture();
  packet.evidence.assessment = null;
  const before = structuredClone(packet.evidence.reader.answers);
  const call = {
    stage: 'assessor',
    start: { runId: 'synthetic-policy' },
    callId: 'assessor-2',
    childSessionId: 'separate-assessor-session',
    end: {
      transcriptArtifact: {
        runId: 'synthetic-policy',
        artifactId: 'assessor-2',
        name: 'synthetic-assessor',
        sha256: 'not-native-proof',
      },
    },
  };
  const result = {
    results: packet.readerTasks.map((task) => ({
      taskId: task.id,
      correct: true,
      misconceptions: [],
      reason: 'A separate synthetic assessment.',
    })),
    findings: [],
  };
  const normalized = materializeAssessmentEvidence(contract, packet, call, result);
  assert.equal(packet.evidence.assessment, null);
  assert.equal(normalized.evidence.assessment.callId, call.callId);
  assert.equal(normalized.evidence.assessment.readerCallId, packet.evidence.reader.callId);
  assert.deepEqual(normalized.evidence.reader.answers, before);
  assert.equal(validateAcceptedResearchPacket(contract, normalized).valid, true);
  normalized.evidence.reader.answers[0].answer = 'A later substituted answer.';
  assert.equal(validateAcceptedResearchPacket(contract, normalized).valid, false);
  assert.throws(() => materializeAssessmentEvidence(contract, packet, { ...call, stage: 'reader' }, result), {
    code: 'ASSESSMENT_NATIVE_REQUIRED',
  });
});
