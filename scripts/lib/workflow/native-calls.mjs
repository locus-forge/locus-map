import { isDeepStrictEqual } from 'node:util';
import { compactPrompt } from './compact-prompts.mjs';
import { rejectDuplicateJsonKeys } from '../../../src/bundle/safety.js';
const roles = {
  R0: 'planner',
  R1: 'researcher',
  R2: 'researcher',
  R3: 'researcher',
  R4: 'researcher',
  R5: 'researcher',
  R6: 'planner',
  R7: 'sourceReviewer',
  author: 'mapAuthor',
  build: 'builder',
  mapReviewer: 'mapReviewer',
  research: 'researchAuthor',
  units: 'researchUnitAuthor',
  synthesis: 'researchAuthor',
  sourceReviewer: 'sourceReviewer',
  authorBuild: 'mapAuthor',
  reader: 'reader',
  assessor: 'assessor',
};
const fail = (code, message) => {
  throw Object.assign(new Error(message), { code });
};
export function stageForLabel(label) {
  const match =
    /^p([1-8])-(R[0-7]|author|build|mapReviewer|research|units|synthesis|sourceReviewer|authorBuild|reader|assessor)$/u.exec(
      label ?? '',
    );
  if (!match) fail('CALL_LABEL', 'Unknown Map stage label.');
  return match[2];
}
// Pi records logical admission before physical dispatch. With Map's attempts:1
// and serial execution, only the final refused admission may lack agent_start.
export function auditNativeAdmissions(terminal, journal, rows, artifacts) {
  const starts = journal.filter((row) => row.kind === 'agent_start');
  const ends = journal.filter((row) => row.kind === 'agent_end');
  const occurrences = new Map();
  const admissions = rows.map((row, ordinal) => {
    let node;
    try {
      node = JSON.parse(row.node);
    } catch {
      fail('ADMISSION_LOG', 'Unreadable native admission node.');
    }
    if (
      row.v !== 4 ||
      row.kind !== 'agent' ||
      row.rcv !== 4 ||
      row.seq !== ordinal ||
      typeof row.ok !== 'boolean' ||
      !/^[a-f0-9]{64}$/u.test(row.key ?? '') ||
      !Array.isArray(node) ||
      node.length !== 3 ||
      node[0] !== stageForLabel(node[1])
    )
      fail('ADMISSION_LOG', 'Unsupported or unordered native admission.');
    const key = JSON.stringify(node.slice(0, 2)),
      occurrence = occurrences.get(key) ?? 0;
    if (node[2] !== occurrence) fail('ADMISSION_LOG', 'Native admission occurrence differs.');
    occurrences.set(key, occurrence + 1);
    if (
      row.ok
        ? typeof row.text !== 'string' || !row.structuredReceipt
        : 'text' in row || 'structuredReceipt' in row
    )
      fail('ADMISSION_LOG', 'Native admission outcome is incomplete or contradictory.');
    return { ...row, phase: node[0], label: node[1] };
  });
  const delta = admissions.length - starts.length;
  if (
    terminal.replay.freshCalls !== admissions.length ||
    delta < 0 ||
    delta > 1 ||
    (terminal.ok !== false && delta !== 0) ||
    ends.some((end) => end.replayed !== false)
  )
    fail('NOT_FRESH_ROOT', 'Fresh native admission count or child replay flags differ from the journal.');
  for (const [ordinal, start] of starts.entries()) {
    const row = admissions[ordinal],
      matchingEnds = ends.filter((end) => end.callId === start.callId);
    const errors = journal.filter((event) => event.kind === 'error' && event.callId === start.callId);
    if (
      row.phase !== start.phase ||
      row.label !== start.label ||
      matchingEnds.length > 1 ||
      row.ok !== (matchingEnds.length === 1 && matchingEnds[0].status === 'completed')
    )
      fail('ADMISSION_LOG', 'Native admission differs from its physical child outcome.');
    if (!row.ok && (terminal.ok !== false || ordinal !== admissions.length - 1))
      fail('ADMISSION_LOG', 'A failed child admission must end the serial run.');
    if (
      (row.ok && errors.length) ||
      (!row.ok && matchingEnds.length === 0 && errors.length !== 1) ||
      errors.some(
        (error) => error.phase !== start.phase || error.label !== start.label || error.replayed !== false,
      )
    )
      fail('ADMISSION_LOG', 'Physical child failure lacks its exact terminal journal evidence.');
  }
  const failure = journal.findIndex(
    (row) => (row.kind === 'error' && row.callId) || (row.kind === 'agent_end' && row.status !== 'completed'),
  );
  if (
    failure !== -1 &&
    journal
      .slice(failure + 1)
      .some(
        (row) =>
          ['agent_queued', 'agent_start', 'agent_end'].includes(row.kind) ||
          (row.kind === 'error' && row.callId),
      )
  )
    fail('ADMISSION_LOG', 'Child execution continued after its terminal failure.');
  if (
    artifacts.some(
      (row) =>
        ['answer', 'result', 'transcript'].includes(row.kind) &&
        !starts.some((start) => start.callId === row.callId),
    )
  )
    fail('CHILD_ARTIFACT_IDENTITY', 'Child artifacts have no physical invocation.');
  const unstarted = journal.filter(
    (row) => row.kind === 'agent_queued' && !starts.some((start) => start.callId === row.callId),
  );
  if (
    journal.some(
      (row) =>
        row.kind === 'error' &&
        row.callId &&
        ![...starts, ...unstarted].some((call) => call.callId === row.callId),
    )
  )
    fail('ADMISSION_LOG', 'A child error has no physical or queued invocation.');
  if (delta === 0) {
    if (unstarted.length) fail('ADMISSION_LOG', 'An unstarted queue entry has no refused admission.');
    return null;
  }
  const last = admissions.at(-1);
  const budgetStops = journal.filter(
    (row) =>
      row.kind === 'log' &&
      row.source === 'runtime' &&
      typeof row.message === 'string' &&
      row.message.startsWith('[workflow:budget] stopped by budget '),
  );
  const stop = budgetStops[0],
    match =
      /^\[workflow:budget\] stopped by budget (totalAgents|runtimeMs): (.+)\. Data received so far is kept\.$/u.exec(
        stop?.message ?? '',
      );
  if (
    last.ok ||
    budgetStops.length !== 1 ||
    !match ||
    stop.phase !== last.phase ||
    terminal.error !== match[2] ||
    unstarted.length > 1 ||
    starts.some((start) => journal.indexOf(start) > journal.indexOf(stop)) ||
    ends.some((end) => journal.indexOf(end) > journal.indexOf(stop))
  )
    fail('PRE_DISPATCH_STOP', 'The final unstarted admission lacks its native budget stop.');
  const errors = journal.filter((row) => row.kind === 'error' && row.callId);
  if (unstarted.length) {
    const queued = unstarted[0],
      error = errors[0];
    if (
      queued.phase !== last.phase ||
      queued.label !== last.label ||
      errors.length !== 1 ||
      error.callId !== queued.callId ||
      error.phase !== last.phase ||
      error.label !== last.label ||
      error.message !== match[2] ||
      error.replayed !== false ||
      journal.indexOf(queued) >= journal.indexOf(error) ||
      journal.indexOf(error) >= journal.indexOf(stop)
    )
      fail('PRE_DISPATCH_STOP', 'Queued admission and native terminal error differ.');
  } else if (errors.length) fail('PRE_DISPATCH_STOP', 'Pre-queue refusal cannot own a physical child error.');
  return { stage: last.phase, label: last.label, axis: match[1] };
}
export function auditNativeCall(input, start, end, child, answer, authority) {
  const stage = stageForLabel(start.label);
  const selector = input.models[roles[stage]] ?? (stage === 'units' ? input.models.researchAuthor : undefined),
    colon = selector.lastIndexOf(':');
  const model = selector.slice(0, colon),
    effort = selector.slice(colon + 1);
  if (
    !authority?.runId ||
    start.runId !== authority.runId ||
    end.runId !== authority.runId ||
    start.phase !== stage ||
    end.phase !== stage
  )
    fail('CALL_IDENTITY', 'Native call run and phase must match the admitted fresh run and stage.');
  if (
    start.attempt !== 1 ||
    start.attempts !== 1 ||
    end.attempt !== 1 ||
    end.attempts !== 1 ||
    start.callId !== end.callId ||
    start.label !== end.label
  )
    fail('CALL_ATTEMPT', 'Native call identity or attempt policy differs.');
  if (end.replayed !== false || end.status !== 'completed')
    fail('CALL_NOT_FRESH', 'Only a completed fresh native child supplies an accepted result.');
  if (
    ![model, selector].includes(start.requestedModel) ||
    start.model !== model ||
    start.thinking !== effort ||
    end.executedModel !== model ||
    end.thinking !== effort ||
    child.executedModel !== model ||
    child.executedThinking !== effort
  )
    fail('MODEL_MISMATCH', 'Requested and actually executed model/effort must match the configured role.');
  if (
    child.version !== 'locus.agent.run-result.v2' ||
    child.status !== 'completed' ||
    child.childSessionId !== end.childSessionId
  )
    fail('CHILD_RESULT_VERSION', 'Missing or unsupported child result envelope.');
  if (
    end.outputAcceptance?.source !== 'tool' ||
    end.outputAcceptance.contractVersion !== 4 ||
    end.outputAcceptance.toolName !== 'workflow_return'
  )
    fail('OUTPUT_ACCEPTANCE', 'Expected current structured tool-result acceptance.');
  const receipt = child.outputAcceptance?.structuredReceipt;
  if (
    receipt?.version !== 4 ||
    receipt.contract?.version !== 4 ||
    receipt.contract?.dialect !== 'locus-json-subset-v1' ||
    receipt.observerRevision !== 'codex-responses-v3' ||
    receipt.validation !== 'accepted' ||
    receipt.customValidation !== 'absent'
  )
    fail('RECEIPT_VERSION', 'Unknown or missing native structured receipt.');
  // The caller first proves fresh root execution and joins the native call artifacts.
  // Pi uses unavailable/unavailable when a fresh result cannot be replayed.
  const receiptIdentity =
    receipt.sourceIdentity === 'unavailable' && receipt.inputIdentity === 'unavailable'
      ? 'fresh-unavailable'
      : 'bound';
  if (
    !authority ||
    !/^[a-f0-9]{64}$/u.test(authority.sourceIdentity ?? '') ||
    !/^[a-f0-9]{64}$/u.test(authority.inputIdentity ?? '') ||
    (receiptIdentity === 'bound' &&
      (receipt.sourceIdentity !== authority.sourceIdentity ||
        receipt.inputIdentity !== authority.inputIdentity)) ||
    !/^[a-f0-9]{64}$/u.test(receipt.schemaSha256 ?? '') ||
    !isDeepStrictEqual(receipt.contract, {
      version: 4,
      dialect: 'locus-json-subset-v1',
      maxAttempts: 2,
      schema: authority.schema,
    })
  )
    fail('RECEIPT_IDENTITY', 'Receipt belongs to another native source/input or structured schema.');
  const allowance = receipt.allowances,
    spent = receipt.spent;
  if (
    !isDeepStrictEqual(end.outputAcceptance, {
      source: 'tool',
      contractVersion: 4,
      toolName: 'workflow_return',
      attempts: spent?.outputAttempts,
    })
  )
    fail(
      'OUTPUT_ACCEPTANCE',
      'Native output acceptance must carry the exact current attempt count and closed fields.',
    );
  if (
    allowance?.outputAttempts !== 2 ||
    allowance.assistantTurns !== input.childLimits.maxTurns ||
    allowance.toolCalls !== input.childLimits.maxToolCalls ||
    allowance.timeoutMs !== input.childLimits.timeoutMs ||
    !spent ||
    !Number.isInteger(spent.outputAttempts) ||
    spent.outputAttempts < 1 ||
    spent.outputAttempts > 2 ||
    !Number.isInteger(spent.assistantTurns) ||
    spent.assistantTurns < 1 ||
    spent.assistantTurns > allowance.assistantTurns ||
    !Number.isInteger(spent.toolCalls) ||
    spent.toolCalls < 1 ||
    spent.toolCalls > allowance.toolCalls ||
    !Number.isFinite(spent.elapsedMs) ||
    spent.elapsedMs < 0 ||
    spent.elapsedMs > allowance.timeoutMs
  )
    fail('RECEIPT_LIMITS', 'Applied limits or spent ledger are absent, unbounded, or inconsistent.');
  if (!Array.isArray(receipt.rawTurns) || receipt.rawTurns.length !== spent.assistantTurns)
    fail('RAW_RECEIPT', 'Raw terminal turns do not cover the declared execution.');
  const responseIds = new Set(),
    callIds = new Set();
  let accepted,
    outputAttempts = 0;
  for (const turn of receipt.rawTurns) {
    if (
      turn.terminal !== 'completed' ||
      typeof turn.responseId !== 'string' ||
      !turn.responseId ||
      responseIds.has(turn.responseId) ||
      !Array.isArray(turn.calls) ||
      typeof turn.workTools !== 'boolean'
    )
      fail('RAW_RECEIPT', 'Invalid or duplicate native response identity.');
    if (accepted !== undefined) fail('RAW_RECEIPT', 'A native response followed accepted output.');
    responseIds.add(turn.responseId);
    const mixed = turn.workTools && turn.calls.length > 0;
    if (mixed || (turn.calls.length === 0 && (!turn.workTools || outputAttempts > 0))) outputAttempts++;

    for (const call of turn.calls) {
      if (typeof call.callId !== 'string' || !call.callId || callIds.has(call.callId))
        fail('RAW_RECEIPT', 'Invalid or duplicate native return-tool call.');
      callIds.add(call.callId);
      if (mixed && call.validation !== 'rejected')
        fail('RAW_RECEIPT', 'Mixed work/output batch cannot supply an accepted result.');
      if (call.validation === 'accepted') {
        if (accepted !== undefined || turn.workTools)
          fail('RAW_RECEIPT', 'Accepted output must be a unique terminal proposal.');
        const envelope = JSON.parse(call.arguments);
        if (!envelope || Object.keys(envelope).length !== 1 || !Object.hasOwn(envelope, 'value'))
          fail('RAW_RECEIPT', 'Invalid raw return-tool envelope.');
        accepted = envelope.value;
        outputAttempts++;
      } else if (call.validation === 'duplicate') {
        const duplicate = JSON.parse(call.arguments);
        if (
          !duplicate ||
          Array.isArray(duplicate) ||
          Object.keys(duplicate).length !== 1 ||
          !Object.hasOwn(duplicate, 'value') ||
          !isDeepStrictEqual(duplicate.value, accepted)
        )
          fail('RAW_RECEIPT', 'Duplicate proposal differs from the accepted output.');
      } else if (call.validation === 'rejected' && accepted === undefined) {
        if (!mixed) outputAttempts++;
      } else fail('RAW_RECEIPT', 'Unknown or invalid return-tool validation state.');
    }
  }
  if (outputAttempts !== spent.outputAttempts)
    fail('RAW_RECEIPT', 'Native output attempt ledger differs from the raw terminal sequence.');
  if (
    [
      'R1',
      'R4',
      'R7',
      'author',
      'build',
      'mapReviewer',
      'research',
      'units',
      'synthesis',
      'sourceReviewer',
      'authorBuild',
      'reader',
      'assessor',
    ].includes(stage) &&
    !receipt.rawTurns.some((turn) => turn.workTools)
  )
    fail(
      'WORK_EVIDENCE_REQUIRED',
      'This stage requires actual source/file/image work before an accepted result.',
    );
  if (
    !isDeepStrictEqual(accepted, receipt.value) ||
    !isDeepStrictEqual(JSON.parse(answer), receipt.value) ||
    !isDeepStrictEqual(JSON.parse(child.text), receipt.value)
  )
    fail('TYPED_VALUE_MISMATCH', 'Raw native return, typed receipt, answer and child result differ.');
  return {
    stage,
    value: receipt.value,
    childSessionId: child.childSessionId,
    callId: start.callId,
    model,
    effort,
    spent,
    receiptIdentity,
  };
}

// Supported Pi composeWorkflowChildTask / formatAgentKickoffPrompt transport.
// These observed instructions are data at the native boundary, not a context attestation.
export function compactNativeTask(input, inputRef, label, unitId, state) {
  return (
    [
      '## Workflow execution context',
      '',
      `pwd (actual execution directory): ${input.projectRoot}`,
      `project root (source context): ${input.projectRoot}`,
      '',
      'Relative tool paths resolve from pwd. Use the exact destinations in your task for shared handoffs and Task-required output files; their assigned writers save and read back those same files. A requested destination does not change cwd or tool/context loading.',
      'Each shared handoff or required output has one assigned writer. Consumers read it only after that writer completes. Replace only your assigned handoff/output files with complete writes; never search other folders for a missing assigned file or recreate it from a returned answer.',
      'If your task assigns you implementation work in a product root, you may inspect and choose/create/edit internal product files there without an exhaustive filename list. This does not override Task-required filenames, narrower write boundaries, or read-only reviewer roles. Preserve unrelated files and all other task/host restrictions. The project-root label alone grants no write permission.',
      'Keep disposable caches and scratch output in ordinary OS/tool temporary locations; write files needed after a temporary worktree expires to their assigned durable destinations before release.',
      'Never modify runtime-owned journals, transcripts, checkpoints, sessions or leases. Explicitly assigned workflow sources and user files are separate from native runtime records.',
    ].join('\n') +
    '\n\n---\n\n' +
    compactPrompt(input, inputRef, label, unitId, state)
  );
}
const nativeKickoffMarker = 'Run the requested sub-agent task in this child session.\n\nPrompt capsule:\n';
const nativeKickoffFooter =
  "\n\nDo the work, then submit the result through the return tool specified in the prompt capsule. Your final message is not the result.\nFinish normally after the return tool accepts the value.\nIf the prompt capsule includes agentSystemPrompt, treat it as this child agent's operating instructions.";
export function auditNativeAssignment(call, input, inputRef, unitId, state) {
  const first = call.transcript.find((row) => row.type === 'message' && row.message?.role === 'user');
  const blocks = first?.message?.content;
  const text = blocks?.length === 1 && blocks[0].type === 'text' ? blocks[0].text : null;
  let capsule;
  try {
    if (
      typeof text === 'string' &&
      text.startsWith(nativeKickoffMarker) &&
      text.endsWith(nativeKickoffFooter)
    ) {
      const source = text.slice(nativeKickoffMarker.length, -nativeKickoffFooter.length);
      rejectDuplicateJsonKeys(source);
      capsule = JSON.parse(source);
    }
  } catch {
    /* Unsupported kickoff is refused below. */
  }
  const expected = {
    version: 'locus.agent.prompt.v2',
    executionMode: 'bare',
    task: compactNativeTask(input, inputRef, call.start.label, unitId, state),
    projectRoot: input.projectRoot,
    workingDirectory: input.projectRoot,
    allowedTools: ['*'],
    maxTurns: input.childLimits.maxTurns,
    depth: 0,
    maxDepth: 1,
  };
  const { modelRole, ...assignment } = capsule ?? {};
  const role =
    modelRole === undefined ||
    isDeepStrictEqual(modelRole, {
      purpose: 'agent',
      requestedRoles: ['agent'],
      role: 'agent',
      source: 'unset',
      inherited: false,
      fallback: true,
    });
  if (!role || !isDeepStrictEqual(assignment, expected))
    fail(
      'COMPACT_ASSIGNMENT',
      'The observed task, execution prelude or capsule differs from the supported closed assignment.',
    );
}

export function observedTools(call) {
  const calls = new Map(),
    results = new Map(),
    callOrder = new Map(),
    resultOrder = new Map();
  for (const [index, entry] of call.transcript.entries()) {
    if (entry.type !== 'message') continue;
    const message = entry.message;
    if (message?.role === 'assistant')
      for (const item of message.content ?? [])
        if (item.type === 'toolCall') {
          if (
            typeof item.id !== 'string' ||
            !item.id ||
            calls.has(item.id) ||
            typeof item.name !== 'string' ||
            !item.arguments ||
            typeof item.arguments !== 'object'
          )
            fail('TOOL_JOURNAL', 'Unknown or duplicate observed tool call.');
          calls.set(item.id, item);
          callOrder.set(item.id, index);
        }
    if (message?.role === 'toolResult') {
      if (
        !calls.has(message.toolCallId) ||
        results.has(message.toolCallId) ||
        calls.get(message.toolCallId).name !== message.toolName
      )
        fail('TOOL_JOURNAL', 'Tool result has no unique preceding call.');
      results.set(message.toolCallId, message);
      resultOrder.set(message.toolCallId, index);
    }
  }
  if (calls.size > call.spent.toolCalls || [...calls.keys()].some((id) => !results.has(id)))
    fail('TOOL_JOURNAL', 'Observed tools exceed the native budget or have missing results.');
  return [...calls.values()].map((call) => ({
    call,
    result: results.get(call.id),
    callOrder: callOrder.get(call.id),
    resultOrder: resultOrder.get(call.id),
  }));
}

/** Exact subset of Pi edit: non-overlapping matches in the original text with LF.
 * Approximate and normalizing replacements are not restored from observations and are rejected.
 */
export function inspectNativeTextEdit(pair, text) {
  const { call, result } = pair,
    args = call.arguments,
    edits = args.edits;
  if (
    call.name !== 'edit' ||
    Object.keys(args).some((key) => !['path', 'edits'].includes(key)) ||
    typeof args.path !== 'string' ||
    !Array.isArray(edits) ||
    !edits.length ||
    typeof text !== 'string' ||
    text.includes('\r') ||
    text.startsWith('\uFEFF') ||
    result.isError !== false ||
    result.content?.length !== 1 ||
    result.content[0].type !== 'text' ||
    !result.content[0].text?.trim() ||
    result.details?.truncation?.truncated
  )
    fail('HANDOFF_EDIT', 'Unsupported or incomplete exact edit observation.');
  const replacements = edits
    .map((edit) => {
      if (
        !edit ||
        Object.keys(edit).length !== 2 ||
        Object.keys(edit).some((key) => !['oldText', 'newText'].includes(key)) ||
        typeof edit.oldText !== 'string' ||
        !edit.oldText ||
        typeof edit.newText !== 'string' ||
        edit.oldText.includes('\r') ||
        edit.newText.includes('\r')
      )
        fail('HANDOFF_EDIT', 'An exact edit needs a nonempty oldText and one newText.');
      const start = text.indexOf(edit.oldText);
      if (start < 0 || text.indexOf(edit.oldText, start + 1) !== -1)
        fail('HANDOFF_EDIT', 'Every edit must match exactly one region of the original text.');
      return { start, end: start + edit.oldText.length, newText: edit.newText };
    })
    .sort((a, b) => a.start - b.start);
  if (replacements.some((row, index) => index && row.start < replacements[index - 1].end))
    fail('HANDOFF_EDIT', 'Exact edits must not overlap in the original text.');
  let next = text;
  for (const row of replacements.toReversed())
    next = next.slice(0, row.start) + row.newText + next.slice(row.end);
  return next;
}

/** Supported SDK read, including explicit continuation by lines. */
export function inspectNativeTextRead(pair, text) {
  const { call, result } = pair,
    args = call.arguments;
  const offset = args.offset ?? 1,
    limit = args.limit;
  if (
    call.name !== 'read' ||
    Object.keys(args).some((key) => !['path', 'offset', 'limit'].includes(key)) ||
    !Number.isSafeInteger(offset) ||
    offset < 1 ||
    (limit != null && (!Number.isSafeInteger(limit) || limit < 1)) ||
    typeof result.isError !== 'boolean' ||
    result.content?.length !== 1 ||
    result.content[0].type !== 'text'
  )
    fail('HANDOFF_READ', 'An assigned text read failed or has unsupported arguments/content.');
  const lines = text.split('\n');
  if (result.isError) {
    // A supported EOF response returns no text and never adds coverage.
    if (
      offset > lines.length &&
      !result.details?.truncation?.truncated &&
      result.content[0].text === `Offset ${offset} is beyond end of file (${lines.length} lines total)`
    )
      return { start: offset, end: offset - 1, total: lines.length };
    fail('HANDOFF_READ', 'An assigned text read failed or has an unknown error observation.');
  }
  const selectedEnd = Math.min(lines.length, offset - 1 + (limit ?? lines.length));
  const truncation = result.details?.truncation;
  let end = selectedEnd,
    suffix = '';
  if (truncation?.truncated) {
    if (
      truncation.firstLineExceedsLimit ||
      truncation.lastLinePartial === true ||
      !['lines', 'bytes'].includes(truncation.truncatedBy) ||
      !Number.isSafeInteger(truncation.outputLines) ||
      truncation.outputLines < 1
    )
      fail('HANDOFF_READ', 'Unsupported or unreadable truncated text observation.');
    end = offset - 1 + truncation.outputLines;
    if (end >= selectedEnd || end > lines.length) fail('HANDOFF_READ', 'Invalid text continuation range.');
    suffix = `\n\n[Showing lines ${offset}-${end} of ${lines.length}${truncation.truncatedBy === 'bytes' ? ' (50.0KB limit)' : ''}. Use offset=${end + 1} to continue.]`;
  } else if (end < lines.length) {
    suffix = `\n\n[${lines.length - end} more lines in file. Use offset=${end + 1} to continue.]`;
  }
  const content = lines.slice(offset - 1, end).join('\n');
  if (
    offset > end ||
    result.content[0].text !== content + suffix ||
    (truncation?.truncated && truncation.content !== content)
  )
    fail('HANDOFF_READ', 'Observed text differs from the assigned file or omits its continuation.');
  return { start: offset, end, total: lines.length };
}
