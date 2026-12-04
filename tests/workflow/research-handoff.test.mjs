/** Real CLI/file handoffs with synthetic research facts. No model, source-truth review or browser execution. */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { researchStageInputs, validateAcceptedResearchPacket } from '../../src/research/contract.js';
import { buildAcceptedPacket, fixtureRevision } from '../research/fixtures.mjs';

const cliPath = fileURLToPath(new URL('../../src/research/cli.mjs', import.meta.url));
const contract = JSON.parse(await readFile(new URL('../../skills/locus-map-research/references/stages.json', import.meta.url)));
const fixture = buildAcceptedPacket(contract, fixtureRevision);
const payloads = [
  { request: fixture.request, readerTasks: fixture.readerTasks.map(({ id, kind, question }) => ({ id, kind, question })) },
  { project: fixture.project, sources: fixture.sources },
  { components: fixture.components },
  { questions: fixture.questions, depth: fixture.depth },
  { sources: [], facts: fixture.facts, gaps: fixture.gaps },
  { relations: fixture.relations, claims: fixture.claims, answerKey: fixture.answerKey },
  { projection: fixture.projection },
  { review: (({ revision, inputs, ...review }) => review)(fixture.review) },
];
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const cli = args => spawnSync(process.execPath, [cliPath, ...args], { encoding: 'utf8' });

async function writeStage(directory, inputPath, stageId, physicalCall, { status = 'accepted', gaps = [] } = {}) {
  const packet = await readJson(inputPath);
  const semanticAttempt = packet.attempts.filter(row => row.stageId === stageId).length + 1;
  const resultPath = join(directory, `${stageId}-result-attempt-${physicalCall}.json`);
  const outputPath = join(directory, `${stageId}-packet-attempt-${physicalCall}.json`);
  await writeFile(resultPath, JSON.stringify({
    schemaVersion: 2, contractVersion: 2, stageId, attempt: semanticAttempt,
    inputs: researchStageInputs(packet, stageId), status,
    payload: payloads[Number(stageId.slice(1))], gaps,
  }), { flag: 'wx' });
  return { outputPath, resultPath, execution: cli(['--packet', inputPath, '--result', resultPath, '--out', outputPath]) };
}

test('CLI ONLY: all eight documented stage snapshots admit in order and publish the accepted R7 packet', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'map-workflow-research-'));
  try {
    let inputPath = join(directory, 'packet-initial.json');
    assert.equal(cli(['--init', inputPath]).status, 0);
    for (let index = 0; index < 8; index += 1) {
      const stageId = `R${index}`;
      const before = await readJson(inputPath);
      const { execution, outputPath } = await writeStage(directory, inputPath, stageId, 1);
      assert.equal(execution.status, 0, execution.stderr);
      assert.deepEqual(await readJson(inputPath), before, 'Admission must preserve its input snapshot');
      const admittedPath = join(directory, `${stageId}-packet.json`);
      await copyFile(outputPath, admittedPath);
      const packet = await readJson(admittedPath);
      assert.deepEqual(packet.completedStages, contract.stages.slice(0, index + 1).map(stage => stage.id));
      inputPath = admittedPath;
    }
    const acceptedPath = join(directory, 'accepted-research.json');
    await copyFile(inputPath, acceptedPath);
    const packet = await readJson(acceptedPath);
    assert.equal(validateAcceptedResearchPacket(contract, packet).valid, true);
    assert.equal(packet.review.status, 'accepted');
    assert.equal(packet.review.authorIds.includes(packet.review.reviewerId), false);
    assert.equal(packet.request.verbatim, fixture.request.verbatim);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('CLI ONLY: malformed physical attempt uses a fresh filename while semantic attempt stays one', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'map-workflow-malformed-'));
  try {
    const initial = join(directory, 'packet-initial.json');
    assert.equal(cli(['--init', initial]).status, 0);
    const malformed = join(directory, 'R0-result-attempt-1.json');
    const refused = join(directory, 'R0-packet-attempt-1.json');
    await writeFile(malformed, JSON.stringify({ schemaVersion: 1 }));
    const failure = cli(['--packet', initial, '--result', malformed, '--out', refused]);
    assert.equal(failure.status, 1);
    assert.match(failure.stderr, /INVALID_STAGE_RESULT/);
    assert.deepEqual((await readJson(refused)).attempts, []);
    const corrected = await writeStage(directory, refused, 'R0', 2);
    assert.equal(corrected.execution.status, 0, corrected.execution.stderr);
    assert.equal((await readJson(corrected.resultPath)).attempt, 1);
    const accepted = await readJson(corrected.outputPath);
    assert.deepEqual(accepted.completedStages, ['R0']);
    assert.deepEqual((await readJson(refused)).completedStages, []);
    const reuse = cli(['--packet', refused, '--result', corrected.resultPath, '--out', corrected.outputPath]);
    assert.equal(reuse.status, 2, 'Existing output is never silently replaced');
    assert.match(reuse.stderr, /EEXIST/);
    assert.deepEqual(await readJson(corrected.outputPath), accepted);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('CLI ONLY: a recorded revise increments semantic history and cannot skip the refused stage', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'map-workflow-revise-'));
  try {
    const initial = join(directory, 'packet-initial.json');
    assert.equal(cli(['--init', initial]).status, 0);
    const frame = await writeStage(directory, initial, 'R0', 1);
    assert.equal(frame.execution.status, 0, frame.execution.stderr);
    const revised = await writeStage(directory, frame.outputPath, 'R1', 1, {
      status: 'revise', gaps: [{ id: 'source-catalog-gap', owner: 'researcher', reason: 'Fixture catalog needs correction.' }],
    });
    assert.equal(revised.execution.status, 1);
    assert.match(revised.execution.stderr, /STAGE_REVISE/);
    assert.deepEqual((await readJson(revised.outputPath)).completedStages, ['R0']);
    const premature = await writeStage(directory, revised.outputPath, 'R2', 1);
    assert.equal(premature.execution.status, 1);
    assert.match(premature.execution.stderr, /UNEXPECTED_STAGE/);
    const corrected = await writeStage(directory, revised.outputPath, 'R1', 2);
    assert.equal(corrected.execution.status, 0, corrected.execution.stderr);
    assert.equal((await readJson(corrected.resultPath)).attempt, 2);
    assert.deepEqual((await readJson(corrected.outputPath)).completedStages, ['R0', 'R1']);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
