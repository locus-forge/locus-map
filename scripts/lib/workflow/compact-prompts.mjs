export function compactQuote(value) {
  return "'" + value.split("'").join("'\\''") + "'";
}
/** Captured instruction values keep old v5 assignments replayable after a wording change. */
export function compactPromptInstructions(version = 3) {
  return {
    setup:
      'This is an assigned stage of one original assignment. The coordinator keeps the shared context and the session list; do not create another task or plan. Continue general preparation only through explicitly declared methods.',
    start: 'First subject action: run exactly this command: ',
    scope:
      'It checks the completed native prefix and issues the assigned materials and instructions. On failure return blocked with the actual reason. Do not change the product, source files, or the results of others. Do not launch new models.',
    reader:
      'You are a fresh reader. Only the public questions, the assigned map, and its real interface are allowed. The answer key, research, previous answers, and source files are forbidden; an unavailable surface means incomplete. Write the first answers once.',
    source:
      'Read all subject sources only with the canonical command from the prepared assignment. General methods are not evidence of reading source files.',
    methods: 'Finite list of allowed method files for your duty: ',
    failure:
      'If prepare failed, do not bypass the failure. Return the following envelope, replacing the reason with the actual error: ',
    finish: version >= 3
      ? 'The proposal is v1. Write the sufficient result with every required field through the write tool; limits are not size targets. Correct contract or material meaning errors before the single assigned finish command; do not polish valid wording. The reader writes first answers once without corrections. Finish admits the proposal, saves the full v2 result and prints only the closed v3 receipt. Pass that receipt unchanged to workflow_return({value: receipt}). Do not read responsePath, repeat the full result, or do other work after finish.'
      : 'The proposal is v1; the single finish forms the physical v2 response. Write the assigned proposal, run the issued finish command, read the whole responsePath with explicit continuation if needed, and pass the ready content to workflow_return. After finish do no other work.',
  };
}
export function compactPrompt(input, inputRef, label, unitId, state) {
  const context = { projectRoot: input.projectRoot, inputRef: inputRef, label: label, unitId: unitId };
  const command = compactCommand(input, context, 'prepare');
  const reader = label.endsWith('-reader');
  const duty = label.split('-').at(-1);
  const blockedAt =
    duty === 'research' || duty === 'synthesis'
      ? state.restartAt
      : duty === 'sourceReviewer'
        ? 'R7'
        : duty === 'units'
          ? 'R4'
          : duty;
  const fallback = {
    schemaVersion: 1,
    researchRevision: state.revision,
    at: blockedAt,
    status: 'blocked',
    returnTo: '',
    payload: duty === 'research' || duty === 'synthesis' ? { stages: [] } : {},
    gaps: [{ id: 'prepare-refused', owner: duty, reason: 'REPLACE_WITH_THE_ACTUAL_PREPARE_ERROR' }],
    units: [],
  };
  if (input.schemaVersion === 5) {
    const parts = input.instructions.prompt;
    const methods = reader
      ? []
      : input.methods.filter((method) => method.duties.includes(duty)).map((method) => method.path);
    return (
      parts.setup +
      '\n' +
      parts.start +
      command +
      '\n' +
      parts.scope +
      '\n' +
      (reader ? parts.reader : parts.source) +
      '\n' +
      parts.methods +
      JSON.stringify(methods) +
      '\n' +
      parts.failure +
      JSON.stringify(input.instructions.schemaVersion >= 3
        ? {schemaVersion:3,kind:'prepare-refused',responsePath:'',researchRevision:fallback.researchRevision,
          at:fallback.at,status:fallback.status,returnTo:'',gaps:fallback.gaps,units:[],decision:{reason:'',gaps:[]}}
        : { schemaVersion: 2, proposal: fallback, decision: { reason: '', gaps: [] } }) +
      '\n' +
      parts.finish
    );
  }
  return (
    'Perform the assigned independent Locus Map duty. First run exactly this command: ' +
    command +
    '\n' +
    'It checks the completed native prefix and issues only the materials and instructions assigned to you. On failure return blocked with a specific reason; do not bypass admission. Do not change the source files of the product or of the sources, or the results of others. Do not launch new models.\n' +
    (reader
      ? 'You are a fresh reader. Only the public questions, the assigned map, and its real interface are allowed. The answer key, research, previous answers, and source files are forbidden; an unavailable surface means incomplete, not a JSON/PNG substitute. Save the first answers once.\n'
      : 'Read and change only the materials of your assigned duty; get all source excerpts with the canonical command from the prepared assignment.\n') +
    'If prepare failed and did not issue materials/finish, do not bypass the failure: return this envelope with the actual reason: ' +
    JSON.stringify({ schemaVersion: 2, proposal: fallback, decision: { reason: '', gaps: [] } }) +
    '\n' +
    'The proposal is v1; the physical response is v2 and is formed by finish. Before returning, check your proposal through the issued finish command. The finish command saves the admitted value in responsePath; read this file and pass its content to workflow_return; do not turn missing evidence into accepted.'
  );
}

export function compactCommand(input, context, action) {
  return (
    'node ' +
    compactQuote(input.productRoot + '/scripts/lib/workflow/compact-native.mjs') +
    ' --context ' +
    compactQuote(JSON.stringify(context)) +
    ' --action ' +
    action
  );
}
export function compactSourceCommand(input, context, query) {
  return (
    'node ' +
    compactQuote(input.productRoot + '/src/research/cli.mjs') +
    ' --workflow-context ' +
    compactQuote(JSON.stringify(context)) +
    ' --source-read ' +
    compactQuote(JSON.stringify(query))
  );
}
