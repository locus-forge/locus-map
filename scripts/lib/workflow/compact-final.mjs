import { validateAcceptedResearchPacket, assessmentEvidenceInputs } from '../../../src/research/contract.js';

/** Semantic final policy. Runtime evidence owners supply observations, never model booleans. */
export function admitCompactFinal(contract, packet, proof = {}) {
  const missing = [];
  if (!validateAcceptedResearchPacket(contract, packet).valid)
    return { accepted: false, status: 'incomplete', missingEvidence: ['accepted-research'] };
  const source = packet.evidence?.sourceReview,
    reader = packet.evidence?.reader,
    assessment = packet.evidence?.assessment;
  if (!proof.buildVerified) missing.push('verified-built-document');
  if (!source?.complete || proof.sourceCallId !== source.callId || proof.sourceAccessComplete !== true)
    missing.push('source-review-access');
  if (!reader?.complete || proof.readerCallId !== reader.callId || proof.observedReaderAccessComplete !== true)
    missing.push('reader-access');
  if (proof.initialReaderContextVerified !== true) missing.push('reader-initial-context');
  if (proof.requestedSurfaceVerified !== true) missing.push('reader-requested-surface');
  if (
    !reader?.answers?.length ||
    reader.answers.some(
      (row) =>
        typeof row.answer !== 'string' || !row.answer.trim() || !row.viewIds?.length || !row.usedSurfaces?.length,
    )
  )
    missing.push('complete-first-answers');
  if (
    !assessment?.complete ||
    proof.assessorCallId !== assessment.callId ||
    assessment.readerCallId !== reader?.callId ||
    assessment.status !== 'accepted' ||
    !assessment.results?.length ||
    assessment.results.some((row) => row.correct !== true || row.misconceptions.length) ||
    assessment.findings.some((row) => row.required && row.status !== 'closed')
  )
    missing.push('accepted-separate-assessment');
  const authors = proof.authorCallIds ?? [];
  if (
    !authors.length ||
    ![source?.callId, reader?.callId, assessment?.callId].every(
      (id) => typeof id === 'string' && id && !authors.includes(id),
    ) ||
    new Set([source?.callId, reader?.callId, assessment?.callId]).size !== 3 ||
    proof.distinctNativeSessions !== true
  )
    missing.push('independent-native-calls');
  return {
    accepted: missing.length === 0,
    status: missing.length ? 'incomplete' : 'accepted',
    missingEvidence: missing,
  };
}

/** Call is supplied by audited native replay; answers/key stay immutable packet inputs. */
export function materializeAssessmentEvidence(contract, packet, call, assessment) {
  if (call.stage !== 'assessor' || !packet.evidence.reader || !assessment)
    throw Object.assign(new Error('An audited assessor and immutable reader evidence are required.'), {
      code: 'ASSESSMENT_NATIVE_REQUIRED',
    });
  const evidence = {
    schemaVersion: 1,
    runId: call.start.runId,
    callId: call.callId,
    sessionId: call.childSessionId,
    transcriptRef: call.end.transcriptArtifact,
    complete: true,
    readerCallId: packet.evidence.reader.callId,
    inputs: structuredClone(assessmentEvidenceInputs(packet)),
    results: structuredClone(assessment.results),
    status: 'accepted',
    findings: structuredClone(assessment.findings),
  };
  const next = { ...packet, evidence: { ...packet.evidence, assessment: evidence } };
  const admitted = validateAcceptedResearchPacket(contract, next);
  if (!admitted.valid)
    throw Object.assign(new Error(JSON.stringify(admitted.diagnostics)), { code: 'ASSESSMENT_EVIDENCE_PACKET' });
  return next;
}
