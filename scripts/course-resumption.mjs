import { createHash } from "node:crypto";

export const hashCourseValue = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const withoutVersion = ({ datasetVersion, fingerprint, ...content }) => content;

/** Replay only each role's permitted proposal fields. No Scripture or source structure changes. */
export function replayCourseCorrections(base, source, architectureOutput, proseOutput) {
  if (JSON.stringify(withoutVersion(base.source)) !== JSON.stringify(withoutVersion(source))) throw new Error("The retained draft's source content differs from the selected source.");
  const architecture = structuredClone(base.architecture), draft = structuredClone(base.draft);
  const boundary = id => { const unit = architecture.units.find(unit => unit.id === id); if (!unit) throw new Error("Unknown correction unit."); return unit; };
  const seen = new Set();
  for (const summary of architectureOutput.summaries) {
    if (seen.has(summary.unitId)) throw new Error("Duplicate summary correction.");
    seen.add(summary.unitId); boundary(summary.unitId).plan.summary = summary.summary;
  }
  if (seen.size !== architecture.units.length) throw new Error("Every retained H2 needs its reviewed summary.");
  for (const update of architectureOutput.observationUpdates ?? []) {
    const plan = boundary(update.unitId).plan, index = plan.observations.findIndex(item => item.domain === update.observation.domain);
    if (index < 0) throw new Error("Unknown observation domain in correction.");
    plan.observations[index] = update.observation;
  }
  for (const update of architectureOutput.connectionUpdates ?? []) {
    const plan = boundary(update.unitId).plan;
    if (!Number.isSafeInteger(update.index) || !plan.connections[update.index]) throw new Error("Unknown connection in correction.");
    plan.connections[update.index] = update.connection;
  }
  for (const update of architectureOutput.connectionAdditions ?? []) boundary(update.unitId).plan.connections.push(update.connection);
  for (const update of architectureOutput.boundaryTextUpdates ?? []) boundary(update.unitId).alternatives = update.alternatives;
  for (const update of architectureOutput.phraseTextUpdates ?? []) {
    const phrase = boundary(update.unitId).plan.phrases.find(phrase => phrase.id === update.phraseId);
    if (!phrase) throw new Error("Unknown phrase in correction."); phrase.contribution = update.contribution;
  }
  for (const unit of draft.units) {
    const plan = boundary(unit.unitId).plan;
    unit.summary = plan.summary; unit.observations = plan.observations; unit.connections = plan.connections;
  }
  const replacements = new Set();
  for (const update of proseOutput.replacements) {
    const key = `${update.unitId}/${update.movementId}/${update.slideIndex}`;
    if (replacements.has(key)) throw new Error("Duplicate prose correction."); replacements.add(key);
    const movement = draft.units.find(unit => unit.unitId === update.unitId)?.movements.find(movement => movement.id === update.movementId);
    if (!Number.isSafeInteger(update.slideIndex) || !movement?.slides[update.slideIndex]) throw new Error("Unknown slide in prose correction.");
    movement.slides[update.slideIndex] = update.slide;
  }
  draft.sourceFingerprint = source.fingerprint;
  return { architecture, draft };
}

export function resumptionProblems(pkg, expected) {
  const problems = [], saved = pkg.resumption;
  if (!saved?.base || !Array.isArray(saved.tasks) || !Array.isArray(saved.executionReceipts)) return ["A resumed proposal needs its retained inputs, actual task outputs and execution receipts."];
  const stages = ["architecture-correction", "prose-correction", "independent-reading"];
  if (saved.tasks.length !== 3 || stages.some(stage => saved.tasks.filter(task => task.stage === stage).length !== 1)) return ["A resumed proposal needs one architecture author, one prose author and a separate reading task."];
  const tasks = Object.fromEntries(saved.tasks.map(task => [task.stage, task]));
  const architectureTask = tasks[stages[0]], proseTask = tasks[stages[1]], reviewTask = tasks[stages[2]];
  const common = { sourceEvidenceSha256: expected.sourceEvidenceSha256, methodSha256: expected.methodSha256 };
  const authorInputs = { ...common, baseSourceSha256: hashCourseValue(saved.base.source), baseArchitectureSha256: hashCourseValue(saved.base.architecture),
    baseDraftSha256: hashCourseValue(saved.base.draft), findingsSha256: hashCourseValue(saved.findings) };
  const inputs = {
    [stages[0]]: authorInputs,
    [stages[1]]: { ...authorInputs, architectureCorrectionSha256: hashCourseValue(architectureTask.output) },
    [stages[2]]: { ...common, architectureSha256: hashCourseValue(pkg.architecture), draftSha256: hashCourseValue(pkg.draft) }
  };
  const runs = new Set(), agents = new Set();
  if (saved.executionReceipts.length !== 3) problems.push("Each resumed task needs exactly one execution receipt.");
  for (const task of saved.tasks) {
    const receipt = saved.executionReceipts.find(item => item.run === task.run);
    if (!task.run || runs.has(task.run) || !task.agentId || agents.has(task.agentId)) problems.push("Resumed task run and agent identities must be unique, including the architect and reviewer.");
    runs.add(task.run); agents.add(task.agentId);
    if (task.authority !== "local-orchestrator-reported" || receipt?.authority !== "local-orchestrator-reported") problems.push("Unsupported resumed execution authority.");
    if (task.model !== expected.model || task.reasoning !== expected.reasoning || receipt?.model !== expected.model || receipt?.reasoning !== expected.reasoning) problems.push("The resumed task differs from the selected model or effort.");
    if (JSON.stringify(task.input) !== JSON.stringify(inputs[task.stage])) problems.push("A resumed author or reviewer input differs from its exact retained inputs.");
    const artifact = task.stage === stages[0] ? pkg.architecture : task.stage === stages[1] ? pkg.draft : pkg.review;
    if (!receipt || receipt.stage !== task.stage || receipt.agentId !== task.agentId
      || receipt.inputSha256 !== hashCourseValue(task.input) || receipt.responseSha256 !== hashCourseValue(task.output)
      || receipt.artifactSha256 !== hashCourseValue(artifact)) problems.push("A resumed task receipt is not bound to its actual input, output and resulting artifact.");
    if (task.stage === stages[2] && receipt?.reviewedDraftSha256 !== hashCourseValue(pkg.draft)) problems.push("The review receipt does not bind the exact final draft.");
  }
  if (JSON.stringify(reviewTask.output) !== JSON.stringify(pkg.review)) problems.push("The imported report differs from the independent reading output.");
  const contributorRuns = [architectureTask.run, proseTask.run].sort();
  if (JSON.stringify((pkg.verification?.authorRun?.split(",") ?? []).sort()) !== JSON.stringify(contributorRuns)
    || pkg.verification?.reviewerRun !== reviewTask.run) problems.push("The architect, writer and reviewer are not the recorded contributors.");
  try {
    const replay = replayCourseCorrections(saved.base, pkg.source, architectureTask.output, proseTask.output);
    if (JSON.stringify(replay.architecture) !== JSON.stringify(pkg.architecture) || JSON.stringify(replay.draft) !== JSON.stringify(pkg.draft)) problems.push("The imported artifacts differ from deterministic replay of the retained author outputs.");
  } catch (error) { problems.push(error instanceof Error ? error.message : "The retained author outputs cannot be replayed."); }
  return problems;
}
