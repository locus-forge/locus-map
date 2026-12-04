import {
  compactInstructionPaths,
  authoringInstructionPaths,
  compactMethodPaths,
  compactMethodForRead,
} from './compact-methods.mjs';
import { claimCompactArtifactRoot, assertCompactArtifactRoot } from './compact-native-evidence.mjs';
import { admitCompactResponse } from './compact-admission.mjs';
import { roleInstructions } from './compact-instructions.mjs';
import { readFile, writeFile, mkdir, copyFile, lstat, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { compactAttemptDirectory, compactReceiptVersion, compactMaterializedReceipt, compactCallResult } from './compact-route.mjs';
import { compactCommand, compactSourceCommand, compactQuote } from './compact-prompts.mjs';
import { verifyMapOutput } from './native-output.mjs';
import { loadChainBundle } from '../../../src/bundle/chain.js';
import { createViewChainState } from '../../../src/viewer/viewChainState.js';
import { observedTools, inspectNativeTextRead, inspectNativeTextEdit } from './native-calls.mjs';
import { observedCompactBuilds } from './compact-builds.mjs';
const fail = (code, message) => {
  throw Object.assign(new Error(message), { code });
};
const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
/**
 * Name a refused observable call by its call id and shape, never by argument text: the refusal crosses into the
 * next role's prepare-refused gap and its saved artifacts, so it must not carry a secret. The full call stays in the
 * native transcript under the same id. A bash call shows its first token only when that token is a known executable
 * name; read, write and edit show their bounded path; nothing else is shown. Work is bounded by fixed prefixes.
 */
const knownExecutables = new Set([
  'awk', 'bash', 'cat', 'cd', 'cp', 'curl', 'cut', 'diff', 'echo', 'egrep', 'fd', 'fgrep', 'find', 'git', 'grep',
  'head', 'jq', 'less', 'locus', 'ls', 'mkdir', 'more', 'mv', 'node', 'npm', 'npx', 'printf', 'python', 'python3',
  'rg', 'rm', 'sed', 'sh', 'sort', 'tail', 'tee', 'touch', 'tree', 'uniq', 'wc', 'wget', 'xargs', 'zsh',
]);
const commandExecutable = (command) => {
  const token = command.slice(0, 256).trimStart().split(/\s/u, 1)[0];
  const name = token.slice(token.lastIndexOf('/') + 1);
  return knownExecutables.has(name) ? name : 'other';
};
const toolDetail = (tool) => {
  const args = tool.arguments && typeof tool.arguments === 'object' ? tool.arguments : {};
  const id = typeof tool.id === 'string' && /^[\w|.:-]{1,160}$/u.test(tool.id) ? `call ${tool.id}, ` : '';
  if (tool.name === 'bash' && typeof args.command === 'string')
    return `(${id}executable ${commandExecutable(args.command)}; arguments withheld, see the native transcript)`;
  if (['read', 'write', 'edit'].includes(tool.name) && typeof args.path === 'string') {
    const path = args.path.slice(0, 400).replace(/\s+/gu, ' ');
    return `(${id}path ${path.length > 200 ? `${path.slice(0, 199)}…` : path})`;
  }
  return `(${id}arguments withheld, see the native transcript)`;
};
export function compactCallDirectory(input, callId) {
  if (!/^call-\d+$/u.test(callId)) fail('CALL_IDENTITY', 'Unsupported physical call identity.');
  return resolve(input.artifactRoot, 'calls', callId);
}
/** Check ownership and each assigned directory before any dependent read or write. */
export async function assertCompactCallPaths(native, callId, { create = false } = {}) {
  const root = native.input.artifactRoot;
  if (native.input.schemaVersion === 5 && !(await assertCompactArtifactRoot(native)))
    fail('ARTIFACT_ROOT', 'The assigned result root has not been claimed.');
  for (const path of [root, resolve(root, 'calls'), compactCallDirectory(native.input, callId)]) {
    if (create && path !== root) {
      try { await mkdir(path); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
    if (!(await lstat(path)).isDirectory() || (await realpath(path)) !== path)
      fail('HANDOFF_PATH', 'An assigned directory must be real and without symbolic links: ' + path);
  }
  for (const name of ['proposal.json', 'final-response.json']) {
    const path = resolve(compactCallDirectory(native.input, callId), name);
    try {
      if (!(await lstat(path)).isFile() || (await realpath(path)) !== path)
        fail('HANDOFF_PATH', 'An assigned result must be a regular file: ' + path);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}
function imagePath(directory, viewId) {
  const root = resolve(directory);
  if (typeof viewId !== 'string') fail('HANDOFF_IMAGE_PATH', 'An image needs an assigned view identifier.');
  const path = resolve(root, viewId + '.png');
  if (dirname(path) !== root)
    fail('HANDOFF_IMAGE_PATH', 'An image must remain inside its assigned images directory.');
  return path;
}
export function compactCallReads(input, callId, state, builds = []) {
  const duty = state.route.stage;
  if (duty === 'reader') return compactReaderFiles(input, state, callId).reads;
  const dir = compactCallDirectory(input, callId);
  const reads = [
    'assignment.json',
    'packet.json',
    'contract.json',
    'instructions.md',
    'proposal.json',
    ...(compactReceiptVersion(input) === 2 ? ['final-response.json'] : []),
  ].map((name) => resolve(dir, name));
  reads.push(...compactMethodPaths(input, duty));
  if (duty === 'authorBuild') {
    const attempt = compactAttemptDirectory(input, state.route);
    reads.push(resolve(attempt, 'author/map.mjs'));
    for (const build of builds) reads.push(
      ...['build.json', 'metrics.json', 'layout-diagnostics.json', 'saved-vs-built.json'].map((name) =>
        resolve(dirname(build.buildPath), name),
      ),
      ...state.packet.projection.views.map((view) => imagePath(resolve(dirname(build.buildPath), 'images'), view.id)),
    );
  }
  return reads;
}

export async function writeCompactJsonOnce(path, value) {
  await mkdir(dirname(path), { recursive: true });
  if ((await realpath(dirname(path))) !== dirname(path))
    fail('HANDOFF_PATH', 'A materialization parent must not be a symbolic link.');
  try {
    await writeFile(path, JSON.stringify(value, null, 2) + '\n', {
      flag: 'wx',
    });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (!(await lstat(path)).isFile() || (await realpath(path)) !== path)
      fail('HANDOFF_PATH', 'An existing materialization must be a regular file.');
    if (!equal(await json(path), value))
      fail('HANDOFF_CHANGED', 'An existing assigned handoff has different meaning: ' + path);
  }
}
export function compactFinishResult(value, responsePath, version = 2) {
  if (version === 3) return compactMaterializedReceipt(value, responsePath);
  return {
    status: value.decision.reason ? 'incomplete' : value.proposal.status,
    reason: value.decision.reason,
    responsePath,
    instruction:
      'Read the ready physical v2 response from responsePath and pass it whole to workflow_return. Do not edit Proposal and decision.',
  };
}

/** Proves the actual child handoff; a schema-valid return alone is insufficient. */
export async function auditCompactHandoff(native, state, call, context, contract) {
  const version = compactReceiptVersion(native.input);
  const tools = observedTools(call),
    dir = compactCallDirectory(native.input, call.callId);
  const proposalPath = resolve(dir, 'proposal.json'),
    responsePath = resolve(dir, 'final-response.json');
  const prepareCommand = compactCommand(native.input, context, 'prepare');
  const finishCommand =
    compactCommand(native.input, context, 'finish') + ' --proposal ' + compactQuote(proposalPath);
  const commandPairs = (command) =>
    tools.filter(
      (pair) =>
        pair.call.name === 'bash' &&
        Object.keys(pair.call.arguments).every((key) => ['command', 'timeout'].includes(key)) &&
        pair.call.arguments.command === command,
    );
  const prepares = commandPairs(prepareCommand),
    finishes = commandPairs(finishCommand);
  const methodForRead = (pair) =>
    pair.call.name === 'read'
      ? compactMethodForRead(native.input, state.route.stage, pair.call.arguments.path)
      : null;
  const methodRead = (pair) => Boolean(methodForRead(pair));
  const returns = tools.filter((pair) => pair.call.name === 'workflow_return');
  const rawReturns = call.receipt.rawTurns.flatMap((turn) => turn.calls);
  for (const pair of returns) {
    const raw = rawReturns.find((row) => row.callId === pair.call.id.split('|')[0]);
    if (
      !raw ||
      !equal(JSON.parse(raw.arguments), pair.call.arguments) ||
      (pair !== returns.at(-1) && (raw.validation !== 'rejected' || pair.result.isError !== true))
    )
      fail('COMPACT_HANDOFF', 'Observed output calls differ from the native format-correction receipt.');
  }
  const returned = returns.at(-1);
  if (
    prepares.length !== 1 ||
    !returned ||
    returns.length !== rawReturns.length ||
    (native.input.schemaVersion === 5
      ? tools
          .slice(0, tools.indexOf(prepares[0]))
          .some((pair) => !methodRead(pair) || pair.resultOrder >= prepares[0].callOrder)
      : tools[0] !== prepares[0]) ||
    returned !== tools.at(-1) ||
    returned.result.isError !== false ||
    rawReturns.find((row) => row.callId === returned.call.id.split('|')[0])?.validation !== 'accepted' ||
    !equal(returned.call.arguments, { value: call.value })
  )
    fail('COMPACT_HANDOFF', 'One first prepare and one final equal workflow_return are required.');
  const prepare = prepares[0];
  for (const pair of tools.filter(methodRead)) inspectNativeTextRead(pair, methodForRead(pair).text);
  if (typeof prepare.result.isError !== 'boolean')
    fail('COMPACT_HANDOFF', 'Prepare has no known success/error outcome.');
  const plainText = (pair) => {
    if (
      pair.result.content?.length !== 1 ||
      pair.result.content[0].type !== 'text' ||
      typeof pair.result.content[0].text !== 'string' ||
      pair.result.details?.truncation?.truncated
    )
      fail('COMPACT_HANDOFF', 'A control command has incomplete or unsupported output.');
    return pair.result.content[0].text;
  };
  if (!plainText(returned).trim())
    fail('COMPACT_HANDOFF', 'The return tool has no complete acceptance result.');
  if (prepare.result.isError) {
    const reason = plainText(prepare).trim(),
      duty = state.route.stage;
    const reasons = [reason],
      footer = '\n\n\nCommand exited with code 2';
    // This is the exact Node CLI error envelope in the installed bash tool, not a paraphrase.
    if (native.input.schemaVersion === 5 && reason.startsWith('compact-native: ') && reason.endsWith(footer))
      reasons.push(reason.slice(0, -footer.length));
    const fallbacks = reasons.map((errorText) => ({
      schemaVersion: 2,
      proposal: {
        schemaVersion: 1,
        researchRevision: state.route.revision,
        at: ['research', 'synthesis'].includes(duty)
          ? state.route.restartAt
          : duty === 'sourceReviewer'
            ? 'R7'
            : duty === 'units'
              ? 'R4'
              : duty,
        status: 'blocked',
        returnTo: '',
        payload: ['research', 'synthesis'].includes(duty) ? { stages: [] } : {},
        gaps: [{ id: 'prepare-refused', owner: duty, reason: errorText }],
        units: [],
      },
      decision: { reason: '', gaps: [] },
    }));
    const expectedReturns = version === 3 ? fallbacks.map(value => ({
      ...compactMaterializedReceipt(value, ''), kind: 'prepare-refused',
    })) : fallbacks;
    if (
      tools.filter((pair) => !methodRead(pair)).length !== 1 + returns.length ||
      tools.filter(methodRead).some((pair) => pair.resultOrder >= prepare.callOrder) ||
      !reason ||
      !expectedReturns.some((fallback) => equal(call.value, fallback)) ||
      prepare.resultOrder >= returned.callOrder
    )
      fail(
        'COMPACT_HANDOFF',
        'A refused prepare permits only its exact blocked fallback without work or effects.',
      );
    return fallbacks.find((value, index) => equal(call.value, expectedReturns[index]));
  }
  let prepared;
  try {
    prepared = JSON.parse(plainText(prepare));
  } catch {
    fail('COMPACT_HANDOFF', 'Unreadable prepare output.');
  }
  if (
    !equal(prepared, {
      assignmentPath: resolve(dir, 'assignment.json'),
      instructionsPath: resolve(dir, 'instructions.md'),
    }) ||
    tools.slice(tools.indexOf(prepare) + 1).some((pair) => pair.callOrder <= prepare.resultOrder)
  )
    fail('COMPACT_HANDOFF', 'Prepare did not complete before work with exactly the assigned paths.');
  await assertCompactCallPaths(native, call.callId);
  if (native.input.schemaVersion === 5)
    await auditCompactMaterials(native, state, call, context, contract, tools);
  if (finishes.length !== 1 || finishes[0].result.isError !== false)
    fail('COMPACT_HANDOFF', 'One successful exact finish command is required.');
  const finish = finishes[0];
  let finished;
  try {
    finished = JSON.parse(plainText(finish));
  } catch {
    fail('COMPACT_HANDOFF', 'Unreadable finish output.');
  }
  if (version === 2 && !equal(finished, compactFinishResult(call.value, responsePath)))
    fail('COMPACT_HANDOFF', 'Finish did not materialize the assigned response.');
  const duty = state.route.stage;
  const authorPath =
    duty === 'authorBuild'
      ? resolve(compactAttemptDirectory(native.input, state.route), 'author/map.mjs')
      : null;
  const commands = new Set([
    prepareCommand,
    finishCommand,
    ...(duty === 'authorBuild' ? [compactCommand(native.input, context, 'build')] : []),
    ...(duty === 'reader' ? [compactCommand(native.input, context, 'reader-start')] : []),
  ]);
  const sourcePrefix =
    'node ' + compactQuote(native.input.productRoot + '/src/research/cli.mjs') + ' --workflow-context ';
  const builds = duty === 'authorBuild' ? observedCompactBuilds(native, state, call, context) : [];
  const allowedReads = new Set(compactCallReads(native.input, call.callId, state, builds.map(row => row.value)));
  for (const pair of tools) {
    const tool = pair.call,
      args = tool.arguments;
    if (tool.name === 'workflow_return') continue;
    const read =
      tool.name === 'read' &&
      typeof args.path === 'string' &&
      Object.keys(args).every((key) => ['path', 'offset', 'limit'].includes(key));
    if (pair !== finish && pair.callOrder >= finish.callOrder) {
      if (version === 3 || !read || args.path !== responsePath)
        fail(
          'COMPACT_HANDOFF_TOOL',
          `After finish only the contracted response protocol is allowed; refused ${tool.name} ${toolDetail(tool)}.`,
        );
      continue;
    }
    if (pair !== finish && pair.resultOrder >= finish.callOrder)
      fail('COMPACT_HANDOFF_TOOL', `All assigned work must complete before finish; unfinished ${tool.name} ${toolDetail(tool)}.`);
    if (read && (allowedReads.has(args.path) || methodForRead(pair))) continue;
    if (
      tool.name === 'write' &&
      typeof args.content === 'string' &&
      Object.keys(args).every((key) => ['path', 'content'].includes(key)) &&
      (args.path === proposalPath || (authorPath && args.path === authorPath))
    )
      continue;
    if (
      tool.name === 'edit' &&
      native.input.schemaVersion === 5 &&
      duty !== 'reader' &&
      args.path === proposalPath
    )
      continue;
    if (
      tool.name === 'edit' &&
      native.input.schemaVersion === 4 &&
      authorPath &&
      args.path === authorPath &&
      typeof args.oldText === 'string' &&
      typeof args.newText === 'string' &&
      Object.keys(args).every((key) => ['path', 'oldText', 'newText'].includes(key))
    )
      continue;
    if (
      tool.name === 'bash' &&
      Object.keys(args).every((key) => ['command', 'timeout'].includes(key)) &&
      (commands.has(args.command) ||
        (!['reader', 'assessor'].includes(duty) &&
          typeof args.command === 'string' &&
          args.command.startsWith(sourcePrefix)))
    )
      continue;
    fail(
      'COMPACT_HANDOFF_TOOL',
      `Unsupported observable ${tool.name} tool for ${duty} ${toolDetail(tool)}. Handoff writers must be explicit: read materials and methods with read, and run through bash only the assigned canonical commands.`,
    );
  }
  const writers = tools.filter(
    (pair) => ['write', 'edit'].includes(pair.call.name) && pair.call.arguments.path === proposalPath,
  );
  let writtenText,
    previousWriterEnd = -1;
  for (const pair of writers) {
    if (pair.callOrder <= previousWriterEnd)
      fail('COMPACT_HANDOFF', 'Proposal writers must be sequential and completely observed.');
    previousWriterEnd = pair.resultOrder;
    if (
      pair.callOrder >= finish.callOrder ||
      pair.resultOrder >= finish.callOrder ||
      pair.result.isError !== false
    )
      fail('COMPACT_HANDOFF', 'All proposal writes must succeed and finish before Node finish.');
    if (pair.call.name === 'write') {
      if (duty === 'reader' && writtenText !== undefined)
        fail('COMPACT_HANDOFF', 'The first reader answers are written once.');
      if (
        Object.keys(pair.call.arguments).some((key) => !['path', 'content'].includes(key)) ||
        typeof pair.call.arguments.content !== 'string' ||
        !plainText(pair).trim()
      )
        fail('COMPACT_HANDOFF', 'The proposal write needs complete explicit text.');
      writtenText = pair.call.arguments.content;
    } else {
      if (native.input.schemaVersion !== 5 || writtenText === undefined)
        fail('COMPACT_HANDOFF', 'An exact proposal edit requires an earlier observed write.');
      writtenText = inspectNativeTextEdit(pair, writtenText);
    }
  }
  let written;
  try {
    written = JSON.parse(writtenText);
  } catch {}
  if (
    !written || (version === 2 && !equal(written, call.value.proposal)) ||
    tools.some(
      (pair) => ['write', 'edit'].includes(pair.call.name) && pair.call.arguments.path === responsePath,
    )
  )
    fail(
      'COMPACT_HANDOFF',
      'The observed proposal writers must produce the returned proposal; the response is Node-owned.',
    );
  const [proposalText, responseText] = await Promise.all([
    readFile(proposalPath, 'utf8'),
    readFile(responsePath, 'utf8'),
  ]);
  const materialized = JSON.parse(responseText);
  if (!equal(JSON.parse(proposalText), written))
    fail('COMPACT_HANDOFF', 'Current proposal or materialized response differs from the returned value.');
  // Derive only from the observed original proposal and its admitted predecessor.
  let admitted = written;
  if (native.input.schemaVersion === 5 && native.input.instructions.schemaVersion === 4 &&
    state.route.stage === 'research' && native.input.researchMode === 'parallel' &&
    written.status === 'accepted') {
    const next = admitCompactResponse(contract, native.input, state, 'research', written);
    admitted = { ...written, units: next.route.units };
  }
  if (!equal(materialized, compactCallResult(admitted, materialized.decision)) ||
    (version === 2 ? !equal(materialized, call.value) :
      !equal(finished, call.value) || !equal(call.value, compactMaterializedReceipt(materialized, responsePath))))
    fail('COMPACT_HANDOFF', 'Current proposal or materialized response differs from the returned value.');
  if (finish.resultOrder >= returned.callOrder)
    fail('COMPACT_HANDOFF', 'Finish must complete before returning.');
  if (version === 3) {
    if (returns.some(pair => pair.callOrder <= finish.resultOrder))
      fail('COMPACT_HANDOFF', 'Every receipt submission must follow completed finish.');
    return materialized;
  }
  const reads = tools.filter(
    (pair) => pair.call.name === 'read' && pair.call.arguments.path === responsePath,
  );
  const covered = new Set();
  for (const pair of reads) {
    if (pair.callOrder <= finish.resultOrder || pair.resultOrder >= returned.callOrder)
      fail('COMPACT_HANDOFF', 'The complete response must be read after finish and before returning.');
    const range = inspectNativeTextRead(pair, responseText);
    for (let line = range.start; line <= range.end; line++) {
      if (covered.has(line)) fail('COMPACT_HANDOFF', 'The response read ranges overlap or repeat.');
      covered.add(line);
    }
  }
  if (covered.size !== responseText.split('\n').length)
    fail('COMPACT_HANDOFF', 'The child did not read the complete materialized response.');
  return materialized;
}
export function compactPublicFiles(input, state) {
  const dir = resolve(compactAttemptDirectory(input, state.route), 'public');
  return {
    documentPath: resolve(dir, 'document.locus-map.json'),
    questionsPath: resolve(dir, 'questions.json'),
    images: state.packet.request.delivery.surfaces.includes('static-images')
      ? state.packet.projection.views.map((view) => ({
          viewId: view.id,
          path: imagePath(resolve(dir, 'images'), view.id),
        }))
      : [],
  };
}
export function compactReaderFiles(input, state, callId) {
  const dir = compactCallDirectory(input, callId),
    publicFiles = compactPublicFiles(input, state);
  return {
    publicFiles,
    reads: [
      resolve(dir, 'assignment.json'),
      resolve(dir, 'instructions.md'),
      resolve(dir, 'proposal.json'),
      ...(compactReceiptVersion(input) === 2 ? [resolve(dir, 'final-response.json')] : []),
      publicFiles.questionsPath,
      ...publicFiles.images.map((image) => image.path),
    ],
    proposalPath: resolve(dir, 'proposal.json'),
  };
}
async function copyPublicFile(source, destination) {
  await mkdir(dirname(destination), { recursive: true });
  try {
    await copyFile(source, destination, constants.COPYFILE_EXCL);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (!equal(await readFile(source), await readFile(destination)))
      fail('PUBLIC_DOCUMENT_CHANGED', 'The public copy differs from its admitted built input.');
  }
}
async function compactPublicInputs(input, state) {
  const files = compactPublicFiles(input, state);
  const source = await loadChainBundle(await readFile(state.build.bundlePath, 'utf8'));
  return {
    ...files,
    questions: {
      purpose: state.packet.request.verbatim,
      audience: state.packet.request.audience,
      delivery: state.packet.request.delivery,
      tasks: state.packet.readerTasks.map(({ id, kind, question }) => ({ id, kind, question })),
      views: createViewChainState(source.chain).navigationRows.map(({ viewId }, index) => ({
        id: viewId,
        number: index + 1,
        label: source.chain.views.find((view) => view.id === viewId).title,
      })),
    },
  };
}
export async function publicCompactHandoff(native, state) {
  await verifyMapOutput(native.input, state);
  const files = await compactPublicInputs(native.input, state);
  await copyPublicFile(state.build.bundlePath, files.documentPath);
  for (const image of files.images)
    await copyPublicFile(
      imagePath(resolve(dirname(state.build.buildPath), 'images'), image.viewId),
      image.path,
    );
  await writeCompactJsonOnce(files.questionsPath, files.questions);
  return files;
}
function compactCallMaterials(prefix, publicInputs) {
  const { native, state, active, contract, context } = prefix;
  const dir = compactCallDirectory(native.input, active.callId),
    attempt = compactAttemptDirectory(native.input, state.route),
    duty = state.route.stage;
  let packet = null;
  const proposalPath = resolve(dir, 'proposal.json');
  const assignment = {
    schemaVersion: 1,
    duty,
    researchRevision: state.route.revision,
    restartAt: state.route.restartAt,
    unit: duty === 'units' ? state.route.units.find((unit) => unit.id === context.unitId) : null,
    proposalPath,
    finishCommand:
      compactCommand(native.input, prefix.context, 'finish') + ' --proposal ' + compactQuote(proposalPath),
  };
  if (duty === 'reader') {
    Object.assign(assignment, {
      publicInputs,
      readerStartCommand: compactCommand(native.input, prefix.context, 'reader-start'),
      capability: { initialContext: 'unproven' },
    });
  } else {
    Object.assign(assignment, {
      packetPath: resolve(dir, 'packet.json'),
      contractPath: resolve(dir, 'contract.json'),
    });
    packet =
      duty === 'assessor'
        ? {
            answers: state.reader?.answers,
            answerKey: state.packet.projection.answerKey,
            readerTasks: state.packet.readerTasks,
            delivery: state.packet.request.delivery,
          }
        : state.packet;
    if (duty !== 'assessor')
      Object.assign(assignment, {
        coordinator: {
          request: native.input.request,
          scopeIn: native.input.scopeIn,
          scopeOut: native.input.scopeOut,
          language: native.input.language,
          audience: native.input.audience,
          delivery: native.input.delivery,
          sources: native.input.sources,
        },
        sourceReadExamples: [
          compactSourceCommand(native.input, prefix.context, {
            kind: 'paths',
            scopeIndex: 0,
            after: '',
          }),
          compactSourceCommand(native.input, prefix.context, {
            kind: 'excerpt',
            scopeIndex: 0,
            path: 'REPLACE_WITH_DISCOVERED_PATH',
            start: 1,
            end: null,
          }),
          compactSourceCommand(native.input, prefix.context, {
            kind: 'excerpt',
            sourceId: 'REPLACE_WITH_REGISTERED_ID',
            start: null,
          }),
        ],
        instructionsToRead: compactMethodPaths(native.input, duty),
      });
    if (duty === 'authorBuild')
      Object.assign(assignment, {
        authorPath: resolve(attempt, 'author/map.mjs'),
        buildCommand: compactCommand(native.input, prefix.context, 'build'),
        authoringInstructions: authoringInstructionPaths(native.input),
      });
  }
  if (native.input.schemaVersion === 5 && duty !== 'reader') {
    const edit = native.input.reuse.selection.edit;
    assignment.edit =
      (duty === 'synthesis' ||
        (duty === 'research' && Number(state.route.restartAt.slice(1)) <= Number(edit.target.slice(1))) ||
        (duty === 'units' && edit.unitIds.includes(context.unitId))) &&
      edit.target
        ? edit
        : null;
  }
  assignment.allowedReadPaths = compactCallReads(native.input, active.callId, state);
  const instructions = roleInstructions(duty, native.input);
  return { assignment, instructions, packet, contract: duty === 'reader' ? null : contract };
}
async function auditCompactMaterials(native, state, call, context, contract, tools) {
  const publicInputs = state.route.stage === 'reader' ? await compactPublicInputs(native.input, state) : null;
  const material = compactCallMaterials({ native, state, active: call, context, contract }, publicInputs);
  const dir = compactCallDirectory(native.input, call.callId);
  const files = [
    { path: resolve(dir, 'assignment.json'), value: material.assignment },
    { path: resolve(dir, 'instructions.md'), value: material.instructions, plain: true },
    ...(material.packet === null
      ? []
      : [
          { path: material.assignment.packetPath, value: material.packet },
          { path: material.assignment.contractPath, value: material.contract },
        ]),
  ];
  const controlPaths = new Set(files.map((file) => file.path));
  const firstWork = tools.find(
    (pair) =>
      !(
        pair.call.name === 'read' &&
        (controlPaths.has(pair.call.arguments.path) ||
          compactMethodForRead(native.input, state.route.stage, pair.call.arguments.path))
      ) &&
      !(
        pair.call.name === 'bash' &&
        pair.call.arguments.command === compactCommand(native.input, context, 'prepare')
      ),
  );
  for (const file of files) {
    if (!(await lstat(file.path)).isFile() || (await realpath(file.path)) !== file.path)
      fail('HANDOFF_MATERIAL', 'An assigned material must remain a regular file: ' + file.path);
    const current = await readFile(file.path, 'utf8');
    let value;
    try {
      value = file.plain ? current : JSON.parse(current);
    } catch {
      fail('HANDOFF_MATERIAL', 'An assigned material cannot be read: ' + file.path);
    }
    if (!equal(value, file.value)) fail('HANDOFF_MATERIAL', 'The assignment content changed: ' + file.path);
    const reads = tools.filter((pair) => pair.call.name === 'read' && pair.call.arguments.path === file.path);
    // Formatting alone does not stale a semantic JSON handoff. Both the original
    // producer form and the current equivalent form remain observable candidates.
    const expected = file.plain ? file.value : JSON.stringify(file.value, null, 2) + '\n';
    const candidates = [...new Set([expected, current])];
    const complete = candidates.some((text) => {
      const covered = new Set();
      try {
        for (const pair of reads) {
          const range = inspectNativeTextRead(pair, text);
          if (firstWork && pair.resultOrder < firstWork.callOrder)
            for (let line = range.start; line <= range.end; line++) covered.add(line);
        }
      } catch {
        return false;
      }
      return covered.size === text.split('\n').length;
    });
    if (!complete)
      fail(
        'HANDOFF_MATERIAL_READ',
        'A confirmed full read of the assigned material is required before dependent work: ' + file.path,
      );
  }
}
export async function prepareCompactCall(prefix) {
  const { native, state, active } = prefix;
  await claimCompactArtifactRoot(native);
  await assertCompactCallPaths(native, active.callId, { create: true });
  const publicInputs = state.route.stage === 'reader' ? await publicCompactHandoff(native, state) : null;
  const material = compactCallMaterials(prefix, publicInputs);
  const dir = compactCallDirectory(native.input, active.callId);
  if (material.packet !== null) {
    await writeCompactJsonOnce(material.assignment.packetPath, material.packet);
    await writeCompactJsonOnce(material.assignment.contractPath, material.contract);
  }
  await writeCompactJsonOnce(resolve(dir, 'assignment.json'), material.assignment);
  const instructionsPath = resolve(dir, 'instructions.md');
  try {
    await writeFile(instructionsPath, material.instructions, { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if ((await readFile(instructionsPath, 'utf8')) !== material.instructions)
      fail('HANDOFF_CHANGED', 'The assigned instruction changed: ' + instructionsPath);
  }
  return { assignmentPath: resolve(dir, 'assignment.json'), instructionsPath };
}
