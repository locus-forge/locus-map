/** Synthetic persisted transport for refusal tests. It never represents a model run. */
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm, realpath, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { compactInput, physical, researchResponse, reviewResponse } from './compact-fixtures.mjs';
import { contract, unitFixtures } from './fixtures.mjs';
import { mapPhysicalCallLimit } from '../../scripts/lib/workflow/route.mjs';
import { applyCompactUnitProvenance } from '../../scripts/lib/workflow/compact-reuse.mjs';
import { compactResponseSchema, mapInputSchema } from '../../scripts/lib/workflow/schemas.mjs';
import { startCompactAdmission, admitCompactResponse, admitCompactUnits } from '../../scripts/lib/workflow/compact-admission.mjs';
import { compactCallResult, compactImportRecord, compactReceiptVersion, compactMaterializedReceipt } from '../../scripts/lib/workflow/compact-route.mjs';
import { compactCommand, compactQuote, compactSourceCommand } from '../../scripts/lib/workflow/compact-prompts.mjs';
import { readSourceObservation } from '../../src/authoring/sourceEvidence.mjs';
import { compactNativeTask } from '../../scripts/lib/workflow/native-calls.mjs';
import { compactFinishResult, prepareCompactCall } from '../../scripts/lib/workflow/compact-handoff.mjs';
import {
  captureCompactMethods,
  compactMethodDeclarations,
} from '../../scripts/lib/workflow/compact-methods.mjs';
import { emptyCompactReuse, applyCompactReuse } from '../../scripts/lib/workflow/compact-reuse.mjs';
import { fileURLToPath } from 'node:url';
export function nativeKickoff(input, inputRef, label, unitId, route) {
  const capsule = {
    version: 'locus.agent.prompt.v2',
    executionMode: 'bare',
    task: compactNativeTask(input, inputRef, label, unitId, route),
    projectRoot: input.projectRoot,
    workingDirectory: input.projectRoot,
    allowedTools: ['*'],
    maxTurns: input.childLimits.maxTurns,
    depth: 0,
    maxDepth: 1,
  };
  return (
    'Run the requested sub-agent task in this child session.\n\nPrompt capsule:\n' +
    JSON.stringify(capsule, null, 2) +
    "\n\nDo the work, then submit the result through the return tool specified in the prompt capsule. Your final message is not the result.\nFinish normally after the return tool accepts the value.\nIf the prompt capsule includes agentSystemPrompt, treat it as this child agent's operating instructions."
  );
}
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
export async function compactNativeFixture({
  directory = tmpdir(),
  malformed = false,
  prepareRefused = false,
  failedChild = false,
  noProgress = false,
  forgedNoProgress = false,
  version = 4,
  instructionVersion = 4,
  // false records a root prepared before kept R4 groups: no prefix field and its original schema.
  reuseKept = true,
  reuse = null,
  mode = 'single',
  unitModel,
  legacyModels = false,
  activeUnitId = '',
  activeResearch = false,
  activeAuthorBuild = false,
  researchResult = null,
  realFinish = false,
} = {}) {
  const hasActiveChild = Boolean(activeUnitId) || activeResearch || activeAuthorBuild;
  const projectRoot = await realpath(await mkdtemp(resolve(directory, 'map-compact-native-')));
  const runId = 'synthetic-compact',
    runDir = resolve(projectRoot, '.locus-pi/runs', runId);
  await mkdir(resolve(runDir, 'runtime/artifacts/published'), {
    recursive: true,
  });
  const input = compactInput(mode);
  if (unitModel !== undefined) input.models.researchUnitAuthor = unitModel;
  if (legacyModels) delete input.models.researchUnitAuthor;
  if (researchResult) {
    const request = researchResult.proposal.payload.stages[0].payload.request;
    for (const field of ['verbatim', 'scopeIn', 'scopeOut', 'language', 'audience', 'delivery'])
      input[field === 'verbatim' ? 'request' : field] = structuredClone(request[field]);
    input.sources = request.sourceScope.map(source => ({ ...source,
      root: fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/u, ''),
      originRoot: '', originPath: '',
    }));
  }
  Object.assign(input, {
    projectRoot,
    artifactRoot: resolve(projectRoot, 'output'),
  });
  if (version === 5) {
    Object.assign(input, {
      schemaVersion: 5,
      executionMode: reuse ? 'verified-reuse' : 'fresh',
      productRoot: resolve(projectRoot, 'product'),
      chromiumPath: resolve(projectRoot, 'chromium'),
      reuse: reuse ?? emptyCompactReuse(),
    });
    if (!reuseKept) delete input.reuse.prefix.kept;
    input.sources[0].root = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/u, '');
    await writeFile(input.chromiumPath, 'Synthetic executable path; never executed.');
    await mkdir(resolve(input.productRoot, 'scripts'), { recursive: true });
    await writeFile(
      resolve(input.productRoot, 'scripts/build-map.mjs'),
      '// Synthetic path contract only.\n',
    );
    for (const row of compactMethodDeclarations(input)) {
      await mkdir(dirname(row.path), { recursive: true });
      await writeFile(row.path, 'Synthetic method input for persisted transport tests: ' + row.id + '\n');
    }
    Object.assign(input, await captureCompactMethods(input));
    const { currentCompactInstructions } = await import('../../scripts/lib/workflow/compact-instructions.mjs');
    input.instructions = currentCompactInstructions(instructionVersion);
  }
  const budget = {
    concurrency: input.unitConcurrency,
    totalAgents: mapPhysicalCallLimit(input),
    runtimeMs: 3600000,
    timeoutMs: 120000,
    toolCalls: 200,
    turns: 200,
  };
  const snapshot = '// Synthetic native transport boundary; not a generated-source or model proof.\n';
  const identity = {
    schemaVersion: 2,
    identityPolicy: 'static-node-only-v1',
    identityCoverage: 'self-contained-static',
    executionSource: 'snapshot',
    scriptSha256: digest(snapshot),
    sourcePath: resolve(projectRoot, '.locus-pi/workflows/locus-map-compact/locus-map-compact.workflow.mjs'),
    snapshotPath: resolve(runDir, `runtime/script-${digest(snapshot)}.workflow.mjs`),
    builtinImports: [],
    unboundDependencies: [],
  };
  const target = { kind: 'name', ref: 'locus-map-compact', source: 'project' };
  const inputSchema = mapInputSchema(contract, { compact: true, version, instructionVersion, reuseKept,
    unitRole: !legacyModels });
  const typedIdentity = {
    kind: 'json',
    dialect: 'locus-json-subset-v1',
    valueSha256: digest(JSON.stringify(input)),
    schemaSha256: digest(JSON.stringify(inputSchema)),
  };
  const binding = {
    schema: 'locus-pi.workflow-launch-binding.v4',
    runId,
    rootLineageId: runId,
    scriptIdentity: identity,
    target,
    recoveryInputSha256: 'b'.repeat(64),
    typedInput: {
      identity: typedIdentity,
      schema: inputSchema,
      value: input,
    },
  };
  let terminal;
  const children = [],
    artifacts = [],
    replay = [],
    journal = [
      {
        runId,
        kind: 'log',
        source: 'runtime',
        message:
          '[workflow:budget] applied concurrency=' +
          budget.concurrency +
          ' totalAgents=' +
          budget.totalAgents +
          ' runtimeMs=3600000 timeoutMs=120000 toolCalls=200 turns=200',
      },
    ];
  async function publish(name, value, kind = 'published', extra = {}) {
    const bytes = Buffer.from(typeof value === 'string' ? value : JSON.stringify(value));
    const artifactId = `fixture-${artifacts.length + 1}`,
      relativePath = `published/${artifactId}.json`;
    const record = {
      runId,
      artifactId,
      name,
      sha256: digest(bytes),
      kind,
      size: bytes.length,
      relativePath,
      mediaType:
        kind === 'transcript'
          ? 'application/x-ndjson'
          : kind === 'result'
            ? 'application/json'
            : 'application/json; charset=utf-8',
      provenance: ['published', 'primary'].includes(kind) ? 'published' : 'fresh',
      createdAt: '2026-10-24T01:00:01Z',
      ...extra,
    };
    await writeFile(resolve(runDir, 'runtime/artifacts', relativePath), bytes);
    artifacts.push(record);
    return { runId, artifactId, name, sha256: record.sha256 };
  }
  const inputRef = await publish('run-input.json', input);
  if (version === 5) await publish('compact-imports.json', compactImportRecord(input));
  async function child(
    duty,
    value,
    ordinal,
    pass = 1,
    decision = { reason: '', gaps: [] },
    callState = initial,
    unitId = '',
    unitOrdinal = 0,
  ) {
    const route = callState.route;
    const proposalValue = value;
    const admitted = duty === 'research' && input.researchMode === 'parallel' && value.status === 'accepted'
      ? { ...value, units: admitCompactResponse(contract, input, callState, duty, value).route.units } : value;
    const fullResult = compactCallResult(admitted, decision);
    const callId = `call-${String(ordinal).padStart(4, '0')}`,
      childSessionId = `child-${ordinal}`,
      label = `p${pass}-${duty}`;
    const assignedResponsePath = resolve(input.artifactRoot, 'calls', callId, 'final-response.json');
    value = compactReceiptVersion(input) === 3
      ? { ...compactMaterializedReceipt(fullResult, prepareRefused ? '' : assignedResponsePath),
          kind: prepareRefused ? 'prepare-refused' : 'materialized' }
      : fullResult;
    const selector = duty === 'units' ? input.models.researchUnitAuthor ?? input.models.researchAuthor : input.models.researchAuthor;
    const colon = selector.lastIndexOf(':');
    const start = {
      runId,
      phase: duty,
      kind: 'agent_start',
      callId,
      label,
      attempt: 1,
      attempts: 1,
      requestedModel: selector.slice(0, colon),
      model: selector.slice(0, colon),
      thinking: selector.slice(colon + 1),
      ts: '2026-10-24T01:00:00Z',
      ...(duty === 'units' ? { slotKey: ['units', label, String(unitOrdinal)].join('\u001f') } : {}),
    };
    journal.push({ ...start, kind: 'agent_queued' }, start);
    if ((unitId && unitId === activeUnitId) || (activeResearch && duty === 'research') ||
        (activeAuthorBuild && duty === 'authorBuild')) return;
    const occurrence = replay.filter((row) => JSON.parse(row.node)[1] === label).length;
    if (failedChild && duty === 'sourceReviewer') {
      journal.push({
        ...start,
        kind: 'error',
        message: 'Synthetic child failure',
        replayed: false,
      });
      replay.push({
        v: 4,
        rcv: 4,
        seq: replay.length,
        kind: 'agent',
        key: 'a'.repeat(64),
        node: JSON.stringify([duty, label, occurrence]),
        ok: false,
      });
      return;
    }
    const receipt = {
      version: 4,
      contract: {
        version: 4,
        dialect: 'locus-json-subset-v1',
        maxAttempts: 2,
        schema: compactResponseSchema(contract, compactReceiptVersion(input)),
      },
      sourceIdentity: identity.scriptSha256,
      inputIdentity: binding.recoveryInputSha256,
      schemaSha256: 'c'.repeat(64),
      observerRevision: 'codex-responses-v3',
      validation: 'accepted',
      customValidation: 'absent',
      value,
      allowances: {
        outputAttempts: 2,
        assistantTurns: 200,
        toolCalls: 200,
        timeoutMs: 120000,
      },
      spent: {
        outputAttempts: 1,
        assistantTurns: 5,
        toolCalls: 5,
        elapsedMs: 100,
      },
      rawTurns: [
        ...Array.from({ length: 4 }, (_, i) => ({
          responseId: `work-${ordinal}-${i}`,
          terminal: 'completed',
          workTools: true,
          calls: [],
        })),
        {
          responseId: `answer-${ordinal}`,
          terminal: 'completed',
          workTools: false,
          calls: [
            {
              callId: `return-${ordinal}`,
              arguments: JSON.stringify({ value }),
              validation: 'accepted',
            },
          ],
        },
      ],
    };
    const answer = JSON.stringify(value),
      result = {
        version: 'locus.agent.run-result.v2',
        status: 'completed',
        childSessionId,
        executedModel: start.model,
        executedThinking: start.thinking,
        text: answer,
        outputAcceptance: { structuredReceipt: receipt },
      };
    const end = {
      ...start,
      kind: 'agent_end',
      status: 'completed',
      replayed: false,
      executedModel: start.model,
      childSessionId,
      outputAcceptance: {
        source: 'tool',
        contractVersion: 4,
        toolName: 'workflow_return',
        attempts: 1,
      },
    };
    const dir = resolve(input.artifactRoot, 'calls', callId),
      proposalPath = resolve(dir, 'proposal.json'),
      responsePath = resolve(dir, 'final-response.json');
    const context = { projectRoot, inputRef, label, unitId };
    if (version === 5 && !prepareRefused)
      await prepareCompactCall({
        native: { input, projectRoot, runId, inputRef },
        state: callState,
        active: { callId },
        contract,
        context,
      });
    await mkdir(dir, { recursive: true });
    const proposalText = JSON.stringify(proposalValue, null, 2) + '\n',
      responseText = JSON.stringify(fullResult, null, 2) + '\n';
    if (!prepareRefused) {
      await writeFile(proposalPath, proposalText);
      if (realFinish) {
        await save();
        const { finishCompactCurrent } = await import('../../scripts/lib/workflow/compact-native.mjs');
        const finished = await finishCompactCurrent(context, proposalPath);
        if (JSON.stringify(finished) !== JSON.stringify(value)) throw new Error('Real finish receipt differs.');
      } else await writeFile(responsePath, responseText);
    }
    const transcript = [
      { type: 'session', version: 3, id: childSessionId },
      {
        type: 'message',
        message: {
          role: 'user',
          content: [
            {
              type: 'text',
              text: nativeKickoff(input, inputRef, label, unitId, route),
            },
          ],
        },
      },
    ];
    const operations = [
      [
        'prepare',
        'bash',
        { command: compactCommand(input, context, 'prepare') },
        JSON.stringify({
          assignmentPath: resolve(dir, 'assignment.json'),
          instructionsPath: resolve(dir, 'instructions.md'),
        }),
      ],
      [
        'proposal',
        'write',
        { path: proposalPath, content: proposalText },
        'Successfully wrote assigned proposal.',
      ],
      [
        'finish',
        'bash',
        {
          command: compactCommand(input, context, 'finish') + ' --proposal ' + compactQuote(proposalPath),
        },
        JSON.stringify(compactFinishResult(fullResult, responsePath, compactReceiptVersion(input))),
      ],
      ...(compactReceiptVersion(input) === 2 ? [['read', 'read', { path: responsePath }, responseText]] : []),
      ['return', 'workflow_return', { value }, 'Value accepted provisionally.'],
    ];
    if (version === 5 && !prepareRefused) {
      const materials = ['assignment.json', 'instructions.md', 'packet.json', 'contract.json'];
      operations.splice(
        1,
        0,
        ...(await Promise.all(
          materials.map(async (name) => [
            'material-' + name,
            'read',
            { path: resolve(dir, name) },
            await readFile(resolve(dir, name), 'utf8'),
          ]),
        )),
      );
    }
    const executed = prepareRefused
      ? operations.filter(([id]) => ['prepare', 'return'].includes(id))
      : operations;
    if (activeAuthorBuild && duty === 'sourceReviewer') {
      const reads = [];
      for (const source of callState.packet.sources) {
        let start = source.lines.start;
        while (start !== null) {
          const observation = await readSourceObservation(input.sources, callState.packet.sources,
            { kind: 'excerpt', sourceId: source.id, start });
          reads.push(['source-' + reads.length, 'bash',
            { command: compactSourceCommand(input, context, observation.request) }, JSON.stringify(observation)]);
          start = observation.nextStart;
        }
      }
      operations.splice(operations.findIndex(([id]) => id === 'proposal'), 0, ...reads);
    }
    receipt.spent.assistantTurns = executed.length;
    receipt.spent.toolCalls = executed.length;
    receipt.rawTurns = [
      ...Array.from({ length: executed.length - 1 }, (_, i) => ({
        responseId: `work-${ordinal}-${i}`,
        terminal: 'completed',
        workTools: true,
        calls: [],
      })),
      receipt.rawTurns.at(-1),
    ];
    for (const [id, name, args, originalText] of executed) {
      const text = prepareRefused && id === 'prepare' ? fullResult.proposal.gaps[0].reason : originalText;
      const toolId = `${id}-${ordinal}`;
      transcript.push({
        type: 'message',
        message: {
          role: 'assistant',
          content: [{ type: 'toolCall', id: toolId, name, arguments: args }],
        },
      });
      transcript.push({
        type: 'message',
        message: {
          role: 'toolResult',
          toolCallId: toolId,
          toolName: name,
          isError: prepareRefused && id === 'prepare',
          content: [{ type: 'text', text }],
        },
      });
    }
    children.push({
      callId,
      transcript,
      value,
      fullResult,
      proposalPath,
      responsePath,
      receipt,
      result,
      end,
    });
    end.resultEnvelopeArtifact = await publish(
      'child-result',
      { content: JSON.stringify(result) },
      'result',
      {
        stage: duty,
        callId,
        childSessionId,
      },
    );
    end.answerArtifact = await publish('child-answer', answer, 'answer', {
      stage: duty,
      callId,
    });
    end.transcriptArtifact = await publish(
      'child-transcript',
      transcript.map(JSON.stringify).join('\n') + '\n',
      'transcript',
      { stage: duty, callId, childSessionId },
    );
    journal.push(end);
    replay.push({
      v: 4,
      rcv: 4,
      seq: replay.length,
      kind: 'agent',
      key: 'a'.repeat(64),
      node: JSON.stringify([duty, label, occurrence]),
      ok: true,
      text: answer,
      structuredReceipt: receipt,
    });
    await publish('compact-call.json', { pass, duty, unitId, response: value }, 'published', {
      stage: duty,
    });
  }
  const initial = applyCompactReuse(contract, input).state;
  let stopped, finalRoute;
  if (activeResearch) {
    await child('research', researchResponse(input, initial), 1);
  } else if (prepareRefused) {
    stopped = physical(initial, 'R0', { stages: [] }, 'blocked');
    stopped.gaps = [
      {
        id: 'prepare-refused',
        owner: 'research',
        reason: 'compact-native: REFUSED: synthetic prerequisite unavailable',
      },
    ];
    await child('research', stopped, 1);
    finalRoute = {
      revision: 1,
      researchRounds: 1,
      outputCorrections: 0,
      reason: 'stage_blocked',
    };
  } else if (noProgress || forgedNoProgress) {
    const first = physical(initial, 'R0', { stages: [] }, 'revise', 'R0');
    await child('research', first, 1);
    const state = admitCompactResponse(contract, input, initial, 'research', first);
    stopped = physical(state, 'R0', { stages: [] }, 'revise', 'R0');
    stopped.gaps[0].reason = 'The same missing distinction, stated in different words.';
    if (forgedNoProgress) stopped.gaps[0].id = 'a-distinct-requirement';
    await child('research', stopped, 2, 2, { reason: 'no_progress', gaps: stopped.gaps }, state);
    finalRoute = {
      revision: 2,
      researchRounds: 2,
      outputCorrections: 0,
      reason: 'no_progress',
    };
  } else {
    let state = initial;
    if (initial.route.stage === 'research') {
      const research = researchResult?.proposal ?? researchResponse(input, initial);
      await child('research', research, 1);
      state = admitCompactResponse(contract, input, initial, 'research', research);
    }
    if (state.route.stage === 'units') {
      const imports = input.reuse?.units ?? [],
        pending = imports.map((row) => ({
          unitId: row.unitId,
          response: { ...row.proposal, researchRevision: state.route.revision },
        }));
      const values = unitFixtures(input, {
        packet: state.packet,
        researchRevision: state.route.revision,
      }).filter((row) => !imports.some((imported) => imported.unitId === row.unitId));
      for (const [index, row] of values.entries()) {
        const response = physical(state, 'R4', { ...row.response.payload, answers: row.answers });
        await child(
          'units',
          response,
          children.length + 1,
          1,
          { reason: '', gaps: [] },
          state,
          row.unitId,
          index,
        );
        if (row.unitId === activeUnitId) break;
        pending.push({ unitId: row.unitId, response });
      }
      if (!hasActiveChild)
        state = applyCompactUnitProvenance(
          input,
          admitCompactUnits(contract, input, state, pending),
          imports,
        );
    }
    if (!hasActiveChild && state.route.stage === 'synthesis') {
      const response = researchResponse(input, state);
      await child('synthesis', response, children.length + 1, 1, { reason: '', gaps: [] }, state);
      state = admitCompactResponse(contract, input, state, 'synthesis', response);
    }
    if (activeAuthorBuild) {
      const review = reviewResponse(input, state);
      await child('sourceReviewer', review, children.length + 1, 1, { reason: '', gaps: [] }, state);
      state = admitCompactResponse(contract, input, state, 'sourceReviewer', review);
      await child('authorBuild', physical(state, 'authorBuild', {}, 'blocked'), children.length + 1,
        1, { reason: '', gaps: [] }, state);
    }
    stopped = physical(state, malformed ? 'assessor' : 'R7', {}, 'blocked');
    if (!hasActiveChild)
      await child('sourceReviewer', stopped, children.length + 1, 1, { reason: '', gaps: [] }, state);
    finalRoute = {
      revision: 1,
      researchRounds: 1,
      outputCorrections: 0,
      reason: 'stage_blocked',
    };
  }
  terminal = {
    runId,
    ok: !malformed && !failedChild,
    scriptIdentity: identity,
    typedInput: typedIdentity,
    budget,
    lineage: { depth: 0, rootRunId: runId },
    storageRootRunId: runId,
    replay: {
      recorded: true,
      replayed: false,
      replayedCalls: 0,
      freshCalls: replay.length,
    },
  };
  if (!hasActiveChild && terminal.ok) {
    terminal.result = {
      schemaVersion: 1,
      status: 'incomplete',
      researchRevision: finalRoute.revision,
      researchRounds: finalRoute.researchRounds,
      outputCorrections: finalRoute.outputCorrections,
      reason: finalRoute.reason,
      gaps: stopped.gaps,
      inputRef,
    };
    await publish('map-result.json', terminal.result, 'primary');
  } else if (!hasActiveChild) terminal.error = malformed ? 'COMPACT_DOMAIN_STAGE' : 'Synthetic child failure';
  async function save() {
    for (const child of children) {
      const record = artifacts.find((row) => row.kind === 'transcript' && row.callId === child.callId);
      const bytes = child.transcript.map(JSON.stringify).join('\n') + '\n';
      record.sha256 = digest(bytes);
      record.size = Buffer.byteLength(bytes);
      child.end.transcriptArtifact.sha256 = record.sha256;
      await writeFile(resolve(runDir, 'runtime/artifacts', record.relativePath), bytes);
      const resultRecord = artifacts.find((row) => row.kind === 'result' && row.callId === child.callId);
      const resultBytes = JSON.stringify({
        content: JSON.stringify(child.result),
      });
      resultRecord.sha256 = digest(resultBytes);
      resultRecord.size = Buffer.byteLength(resultBytes);
      child.end.resultEnvelopeArtifact.sha256 = resultRecord.sha256;
      await writeFile(resolve(runDir, 'runtime/artifacts', resultRecord.relativePath), resultBytes);
    }
    await writeFile(identity.snapshotPath, snapshot);
    await writeFile(resolve(runDir, 'runtime/launch-binding.json'), JSON.stringify(binding));
    if (!hasActiveChild && terminal) await writeFile(resolve(runDir, 'runtime/result.json'), JSON.stringify(terminal));
    await writeFile(
      resolve(runDir, 'runtime/artifacts/index.json'),
      JSON.stringify({
        version: 'locus.workflow.artifacts.v1',
        runId,
        artifacts,
      }),
    );
    await writeFile(resolve(runDir, 'runtime/journal.ndjson'), journal.map(JSON.stringify).join('\n') + '\n');
    await writeFile(resolve(runDir, 'runtime/replay.ndjson'), replay.map(JSON.stringify).join('\n') + '\n');
  }
  await save();
  return {
    projectRoot,
    runId,
    runDir,
    inputRef,
    input,
    budget,
    binding,
    artifacts,
    children,
    replay,
    journal,
    terminal,
    save,
    dispose: () => rm(projectRoot, { recursive: true, force: true }),
  };
}
