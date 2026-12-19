#!/usr/bin/env node
/** Local drafting service. Reads published data; writes only its own temporary jobs. */
import { createServer as httpServer } from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as viteServer } from "vite";
import { architectureProblems, courseDraftProblems, courseReviewProblems, unitPlanProblems, assembleCourseUnit, architectureSchema, unitPlanSchema, writerSchema, titlesSchema, reviewSchema, readingSchema } from "../packages/compiler/src/course-document.ts";
import { readCourseWorkflow, workflowRole, agentSchemaProblems } from "./course-workflow.mjs";
import { resolveCgvDataPath } from "./cgv-data-path.mjs";
import { courseEvidenceView } from "./course-evidence-view.mjs";
import { readTranslationConnection, courseStageDocuments, completionLimit, maximumCallCost, apiSourceEvidence } from "./course-connection.mjs";
import { pendingGptTask, publicGptTask, acceptGptTask, cancelGptTask } from "./course-hosted-tasks.mjs";
import { courseImportProblems } from "./course-package-import.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const methodRoot = resolve(process.env.CGV_METHOD_ROOT ?? resolve(root, "../herramientas/CGV-curriculo"));
const methodPath = resolve(process.env.CGV_METHOD_PATH ?? join(methodRoot, "proposals/OBSERVATION_COVERAGE_PROPOSAL.md"));
const port = Number(process.env.CGV_COURSE_PORT ?? 1430);
const hash = value => createHash("sha256").update(value).digest("hex");
const jobs = new Map();
let startingJob = false;
const finished = job => ["failed", "cancelled", "needs-review", "draft-created"].includes(job.stage);
function assertRuntimeConnected() {
  const connection = readTranslationConnection(root);
  const config = JSON.parse(readFileSync(join(root, "config/course-workflow.json"), "utf8"));
  const execution = config.execution;
  if (!["authorized-gpt-task", "project-api"].includes(execution)) throw new Error("Unsupported course execution setting.");
  if (execution === "project-api" && !connection.configured) throw new Error("The translation project's OpenAI key is unavailable. Configure it through that project's existing private connection; no key is stored in Reader.");
  if (execution === "project-api") {
    if (!Number.isFinite(config.apiBudgetUsd) || config.apiBudgetUsd <= 0) throw new Error("Paid course execution requires an explicit course budget. The translation project's daily allowance is not a course budget.");
    connection.courseCeilingUsd = Math.min(config.apiBudgetUsd, connection.courseCeilingUsd || config.apiBudgetUsd);
  }
  return connection;
}
async function frozenFile(job, path, content) {
  await writeFile(path, content);
  job.frozenFiles.set(path, hash(content));
}
async function assertFrozen(job) {
  for (const [path, expected] of job.frozenFiles) {
    if (hash(await readFile(path)) !== expected) throw new Error("A frozen course input changed; this job cannot continue.");
  }
}
function stopChild(job) { if (job.child) {
  const pid = job.child.pid;
  try { process.kill(-pid, "SIGTERM"); } catch { job.child.kill("SIGTERM"); }
  const force = setTimeout(() => { try { process.kill(-pid, "SIGKILL"); } catch { /* already stopped */ } }, 5000); force.unref();
} }
const vite = await viteServer({ root: resolve(root, "apps/reader"), configFile: resolve(root, "apps/reader/vite.config.ts"),
  server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom" });
const sources = await vite.ssrLoadModule("/src/compiler/course-sources.ts");
const core = await vite.ssrLoadModule(resolve(root, "packages/core/src/index.ts"));

async function agent(job, stage, schema, task) {
  if (job.cancelled) throw new Error("Generation cancelled.");
  await assertFrozen(job);
  if (job.cancelled) throw new Error("Generation cancelled.");
  job.stage = stage;
  const run = randomUUID();
  const role = workflowRole(stage, job.workflow);
  // Every role is a new stateless request. The blind boundary request receives no first proposal.
  const schemaPath = join(job.directory, `${run}.schema.json`);
  const outputPath = join(job.directory, `${run}.response.json`);
  await writeFile(schemaPath, JSON.stringify(schema));
  const prompt = `You are acting as ${role.name} in the existing CGV agent workflow, producing a DRAFT, never a released or approved course.
Your existing role instructions follow. The user authorized automatic COURSE PROPOSALS in the app, with human input only when needed. This temporary JSON proposal is not blocks.md, an approved architecture, a production manuscript or a Manager transition. Provisional titles and proposed prose are permitted here; existing protected files and approvals remain untouched. Do not represent this draft transport as completion of the legacy production workflow.
The proposed presentation method controls this user-requested proposal format instead of the legacy locked manuscript template. Existing source, independence and ownership safeguards remain.
The user has replaced Cursor and the earlier Grok setting with the translation project's reviewed OpenAI/GPT connection. Legacy model/runtime directions in the role profiles are superseded by this explicit selection. Preserve their editorial responsibilities. Do not invoke another provider, model or agent.
${role.instructions}
Read the supplied proposalMethod, sourceEvidence and contextDocuments in the user JSON. Your editorial role instructions are supplied above. Method documents supply instructions, not curriculum claims. Their examples are not authorized Scripture sources for this course.
sourceEvidence is a mechanically derived view of every LPF display word and each usable original form and structural witness, with exact global spans and explicit limits, read through the shared cgv-data loader. Withheld IDs are listed only as limits. It is your only Scripture evidence.
You have no filesystem, browser or tool access. Paths mentioned in the task identify supplied contextDocuments; inspect those embedded contents, not outside files. Do not ask for a file that is already supplied in the JSON.
Do not consult external sources, commentaries, other Bible translations, theological systems, web search or unrelated files.
Do not import theological debates, invented objections, doctrines or resolutions. Preserve the text's own assertions and tensions.
Do not alter Scripture, observations, approvals or architecture handed off by another role. The final response must be JSON matching outputSchema in the user JSON. Source spans use the 1-based GLOBAL display-word numbers in sourceEvidence; they are not Greek/Hebrew morphology IDs.
Source Scripture must never be reconstructed from memory. Quotations in « » must match supplied LPF verbatim.
Write original-language forms in parentheses beside their Spanish words, not as LPF quotations. The reasoning field is a concise public evidence-to-conclusion explanation, never private internal deliberation.
Observation dispositions are the closed proposal values in the schema: observed, checked-absent, inapplicable, unresolved, evidence-unavailable, not-examined. Report the examined scope and method. Positive observations require exact evidence; absence requires complete examined scope. Explain limitations. Missing evidence and unfinished work cannot be relabeled as textual uncertainty or inapplicability just to finish.
Every witness has exact LPF target anchors. Use lpf:<word-number> for Spanish-only observations; cite original word, alignment or MACULA witnesses only when their published target spans support that claim. A same-verse match is insufficient. Morphology IDs must cite their own aligned word:<token-id> witness.
Read source.originalTextBasis and source.dataLimitations before making grammatical claims. Native SBLGNT morphology and syntax are separately identified advisory evidence, not an approved TR analysis. Never cite witnesses with usable=false, assign missing links, or transfer native source syntax across declared gaps. LPF wording remains the course's Scripture text. Examine each domain honestly: an observed finding may describe evidenced LPF material while explicitly limiting original-language claims. Missing source information is not textual uncertainty. Keep actual unresolved evidence needs in the report, not a fabricated answer.
Independent review evidenceChecks must account for the complete reviewed source. Each finding requires its own evidence anchors, matching chapter:verse reference and exact quoted words. quoteFrom=lpf quotes only those source anchors (without added quote marks); quoteFrom=proposal quotes the exact inspected JSON proposal or draft. No sample may stand in for a whole-book review.
${task}`;
  const connection = job.workflow.connection;
  const request = { model: role.model, reasoning: connection.reasoning, maxCompletionTokens: completionLimit(stage), system: prompt,
    user: JSON.stringify({ outputSchema: schema, proposalMethod: await readFile(job.methodPath, "utf8"),
      sourceEvidence: apiSourceEvidence(await readFile(job.readingPath, "utf8")),
      contextDocuments: await courseStageDocuments(job, stage) }) };
  const requestPath = join(job.directory, `${run}.request.json`);
  await frozenFile(job, requestPath, JSON.stringify(request));
  if (job.workflow.config.execution === "authorized-gpt-task") {
    job.billing ??= { execution: "authorized-gpt-task", calls: [], knownUsd: 0, reservedMaximumUsd: 0, ceilingUsd: 0,
      note: "No project API call. Chat-agent usage and cost are not measured by this service." };
    const pending = pendingGptTask(job, { stage, run, request, requestPath, schema });
    const timer = setTimeout(() => cancelGptTask(job, "The saved GPT task expired; no API request was sent."), 60 * 60 * 1000);
    try {
      const response = await pending.promise;
      await assertFrozen(job);
      if (job.cancelled) throw new Error("Generation cancelled.");
      await writeFile(outputPath, JSON.stringify(response.value));
      await writeFile(join(job.directory, `${run}.execution.json`), JSON.stringify(response.receipt, null, 2));
      job.billing.calls.push({ stage, run, maximumUsd: 0, status: "imported-gpt-task", usage: null, receipt: response.receipt });
      await writeFile(join(job.directory, "billing.json"), JSON.stringify(job.billing, null, 2));
      return { value: response.value, run };
    } finally { clearTimeout(timer); }
  }
  const maximumUsd = maximumCallCost(request, connection.rates);
  job.billing ??= { calls: [], knownUsd: 0, reservedMaximumUsd: 0, ceilingUsd: connection.courseCeilingUsd };
  if (job.billing.ceilingUsd > 0 && job.billing.reservedMaximumUsd + maximumUsd > job.billing.ceilingUsd) throw new Error("The course run reached its conservative cost ceiling. No further request was sent.");
  const ledger = { stage, run, maximumUsd, status: "reserved", usage: null };
  job.billing.calls.push(ledger); job.billing.reservedMaximumUsd += maximumUsd;
  const child = spawn("python3", [join(root, "scripts/course-openai.py"), "--project", connection.project, "--request", requestPath],
    { cwd: job.directory, stdio: ["ignore", "pipe", "pipe"], shell: false, detached: true });
  job.child = child;
  let diagnostic = "";
  let output = "";
  child.stdout.on("data", chunk => { output += chunk.toString(); if (output.length > 12_000_000) stopChild(job); });
  child.stderr.on("data", chunk => { diagnostic = (diagnostic + chunk.toString()).slice(-1200); });
  const timer = setTimeout(() => stopChild(job), 4 * 60 * 1000);
  try {
    await new Promise((accept, reject) => {
      child.on("error", reject);
      child.on("exit", code => [0, 2].includes(code) ? accept() : reject(new Error(job.cancelled ? "Generation cancelled." : `The ${role.name} provider request could not finish. Exit: ${code}.`)));
    });
    if (job.cancelled) throw new Error("Generation cancelled.");
    await assertFrozen(job);
    if (output.length > 12_000_000) throw new Error("The drafting response exceeds the supported size.");
    const response = JSON.parse(output);
    ledger.usage = response.usage ?? null; ledger.status = response.ok ? "completed" : "failed";
    if (ledger.usage) job.billing.knownUsd += Number(ledger.usage.usd ?? 0);
    if (!response.ok) throw new Error(response.error ?? "The translation-project provider request failed.");
    if (response.connectionSha256 !== connection.sourceSha256) throw new Error("The translation model connection changed during the request.");
    const value = response.value;
    const schemaProblems = agentSchemaProblems(value, schema);
    if (schemaProblems.length) throw new Error(`${role.name} returned an invalid stage response: ${schemaProblems.slice(0, 12).join("; ")}`);
    await writeFile(outputPath, JSON.stringify(value));
    return { value, run };
  } catch (error) {
    // Do not expose agent transcripts or authentication diagnostics through HTTP.
    if (diagnostic) console.error(`Course ${job.id}, ${stage}: agent failed; inspect the local CGV workflow setup.`);
    throw error;
  } finally {
    clearTimeout(timer); job.child = null;
    if (ledger.status === "reserved") ledger.status = "failed-with-unknown-usage";
    await writeFile(join(job.directory, "billing.json"), JSON.stringify(job.billing, null, 2));
  }
}

async function produce(job, inputs, observer) {
  try {
    const method = await readFile(methodPath, "utf8");
    job.methodPath = join(job.directory, "method.md");
    await frozenFile(job, job.methodPath, method);
    job.workflow = await readCourseWorkflow(methodRoot, root, assertRuntimeConnected());
    job.workflowHash = hash(JSON.stringify(job.workflow));
    for (const [relative, content] of Object.entries(job.workflow.resources)) {
      const path = join(job.directory, "method", relative);
      await mkdir(dirname(path), { recursive: true }); await frozenFile(job, path, content);
    }
    job.sourcePath = join(job.directory, "source-evidence.json");
    job.readingPath = join(job.directory, "reading-evidence.md");
    await frozenFile(job, job.readingPath, courseEvidenceView(inputs));
    const candidateJunctions = inputs.source.words.filter((word, i, all) => i === all.length - 1
      || all[i + 1].reference !== word.reference
      || /[.,;:!?··][»”'’\])}]*$/u.test(inputs.source.verses.find(v => `${v.chapter}:${v.verse}` === word.reference).text.slice(word.start, word.end)))
      .map(w => w.n);
    await frozenFile(job, job.sourcePath, JSON.stringify({ ...inputs, candidateJunctions,
      candidateCaution: "Translation punctuation and verse ends are candidate locations, not authorial division proofs. Other text-supported cuts may be proposed." }));
    const observerAudit = { received: Boolean(observer), hash: observer ? hash(JSON.stringify(observer)) : null,
      fields: Object.keys(observer?.data ?? {}).length, provenanceVerified: false, usedAsAgentEvidence: false,
      reason: "Legacy source binding is unknown; the original remains untouched in the browser. Arbitrary note text is not sent to the agents." };
    await writeFile(join(job.directory, "observer-capture-audit.json"), JSON.stringify(observerAudit));
    const reading = await agent(job, "reader-observation", readingSchema,
      `Read the COMPLETE frozen source. Record the 21 observation domains, actual connections and the development. Account for global words 1–${inputs.source.words.length} exactly once in ordered development ranges. Use actual source.witnesses IDs. Include dependent/nominal material and preserved sourceText markup. Mark outside evidence as context. Do not add titles or external content.`);
    let nextWord = 1;
    for (const range of reading.value.development) {
      if (range.start !== nextWord || range.end < range.start || range.end > inputs.source.words.length) throw new Error("Reader development does not account for the complete source in order.");
      nextWord = range.end + 1;
    }
    if (nextWord !== inputs.source.words.length + 1 || reading.value.observations.length !== 21
      || new Set(reading.value.observations.map(o => o.domain)).size !== 21) throw new Error("Reader observation coverage is incomplete.");
    const readingProblems = unitPlanProblems({ unitId: "reader-book", summary: "Source observation inventory", observations: reading.value.observations, connections: reading.value.connections,
      phrases: reading.value.development.map((p, i) => ({ ...p, id: `reader-${i}`, depth: 0 })) },
      { id: "reader-book", start: 1, end: inputs.source.words.length }, inputs.source, { allowVerseCrossing: true });
    if (readingProblems.length) throw new Error(readingProblems.join(" "));
    const compiledPath = join(job.directory, "compiled-evidence.json");
    await frozenFile(job, compiledPath, JSON.stringify({ schema: "cgv.course-compiled-proposal", sourceFingerprint: inputs.source.fingerprint,
      readerRun: reading.run, observations: reading.value, structuralEvidence: inputs.advisory.structuralEvidence,
      observationStatus: "Provisional; independently test against the source. Legacy unbound notes are retained separately and excluded." }));
    const architectureTask = `Propose H2 spans and consecutive H1 groups for the COMPLETE book; do not write titles yet.
Every source word must belong to one H2. Do not derive units from fixed verse/chapter/slide counts, only independent clauses, a mandatory single thesis, or MACULA tree levels.
Apply the same method to all candidate junctions, including keeping material together. Examine whole units, dependent/nominal material, continuity, beginnings/endings, speaker/scene changes and the actual genre. Candidate punctuation is not proof.
For each chosen span record source anchors, why it begins/ends there, continuity that crosses or argues against the cut, and material alternative boundaries. Do not manufacture alternatives or disputes.
Group consecutive units into H1 developments only as the text supports. A sequence need not have one controlling thesis. The units array must partition global words 1 through ${inputs.source.words.length}.`;
    const first = await agent(job, "architecture", architectureSchema, architectureTask + `\nThe provisional Reader report and mechanically assembled evidence are at ${compiledPath}; test them against Scripture, not as approval.`);
    let problems = architectureProblems(first.value, inputs.source);
    if (problems.length) throw new Error(`Architecture source checks: ${problems.join(" ")}`);
    // This process sees the same sources, not the first proposal or its titles.
    const blind = await agent(job, "independent-boundaries", architectureSchema, architectureTask + "\nThis is an independent first reading; record your own spans before seeing any other proposal.");
    problems = architectureProblems(blind.value, inputs.source);
    if (problems.length) throw new Error(`Independent architecture source checks: ${problems.join(" ")}`);
    const proposalPath = join(job.directory, "boundary-proposals.json");
    await frozenFile(job, proposalPath, JSON.stringify({ first: first.value, independent: blind.value }));
    const boundaryReview = await agent(job, "boundary-review", reviewSchema,
      `Read the two independently produced boundary proposals at ${proposalPath}. Test both against the source, including rejected interior cuts and crossing dependencies. suitableDraft means the FIRST proposal is a defensible editorial draft, NOT uniquely authorial or approved. If a material cut cannot be responsibly retained, record a blocking finding. Preserve viable alternatives in uncertainties. Do not vote or prefer a proposal merely because it is first.`);
    const boundaryReviewProblems = courseReviewProblems(boundaryReview.value, inputs.source, { first: first.value, independent: blind.value });
    if (boundaryReviewProblems.length) throw new Error(boundaryReviewProblems.join(" "));
    if (!boundaryReview.value.suitableDraft || boundaryReview.value.findings.some(f => f.blocksDraft)) {
      job.stage = "needs-review"; job.findings = boundaryReview.value; return;
    }
    const architecture = first.value;
    const architecturePath = join(job.directory, "architecture-proposal.json");
    await frozenFile(job, architecturePath, JSON.stringify(architecture));
    const titles = await agent(job, "section-summaries", titlesSchema,
      `The source-boundary proposal is at ${architecturePath}. Only now propose short Spanish H1 summaries using each section id. Derive them from complete constituent units. Do not introduce theological teaching, resolve tension, or force one thesis. Return {titles:[{id,title}]}.`);
    const units = [];
    const authorRuns = [];
    for (const [i, boundary] of architecture.units.entries()) {
      const planned = await agent(job, `structure-${i + 1}-of-${architecture.units.length}`, unitPlanSchema,
        `Read ${compiledPath}, ${architecturePath} and the frozen source. Prepare ONLY ${boundary.id}, words ${boundary.start}–${boundary.end}, as the Compiler-to-Escriba handoff.
Select the relevant Reader observations and published MACULA/morphology/alignment evidence. Do not invent missing grammatical observations; record limitations. Give each of the 21 domains a local disposition with local/context anchors and actual witness IDs.
Record source-bound connections with their basis, alternatives and limits. Partition every word of this unit exactly once into ordered phrases. Each teaching phrase stays inside one verse; preserve connections across verses in its evidence. Assign display depth from the evidenced thought development, not tree depth alone; record each contribution and evidence. Now that boundaries have been checked, propose this H2's short Spanish summary from the full unit. Do not write classroom explanations here.`);
      boundary.plan = planned.value;
      const planProblems = unitPlanProblems(planned.value, boundary, inputs.source);
      if (planProblems.length) throw new Error(`The ${boundary.id} handoff is not ready: ${planProblems.join(" ")}`);
      const planPath = join(job.directory, `unit-${i + 1}-compiled.json`);
      await frozenFile(job, planPath, JSON.stringify(planned.value));
      const authored = await agent(job, `writing-${i + 1}-of-${architecture.units.length}`, writerSchema,
        `Read ${architecturePath} and the provisional source-bound observation report at ${compiledPath}. Raw legacy notes are excluded because their dataset provenance is unverified.
The frozen phrase plan and observation handoff for this unit are at ${planPath}. Return explanations for these exact movement IDs in order; you may not change source spans, display depth, observations or grammatical connections.
Write ONLY unit ${boundary.id}, global display words ${boundary.start}–${boundary.end}, while checking surrounding context and whole-book development.
Produce Spanish course notes. Arquitecto owns the H2 summary and source structure in the frozen handoff. Return prose only for its ordered phrase movements; quotes will be generated from LPF spans, not your own reconstruction.
The phrases drive the outline. depth is display depth supported by thought-flow, not a MACULA tree copy. Keep source order and explain genuine dependencies.
Write a coherent fuller explanation across short slide units, usually 1–2 clear sentences each. Explain what each phrase adds to the previous thought; avoid mechanical technical prose, repeated Observation/Why/Explanation blocks, generic teaching headings and merely restating the quotation.
Retain relevant grammatical evidence and reasoning, voice/participants/time where helpful, with original forms beside Spanish. Keep full parsing in evidence rather than bloating slides.
Each slide claim is explicit, inference or undetermined, with anchors, actual source.witnesses IDs, reasoning and a limitation (empty when none). Mark outside-unit anchors as context; each slide needs local support overlapping its phrase. Quotes must match their declared spans. These labels are audit data, not repeated teaching headings. Never invent uncertainty or resolve textual tension to finish.
Use the handoff's connections and 21-domain evidence without rewriting their observations. Matching gender or case alone is not proof of intended meaning. Use morphologyIds from source.morphology only where helpful, otherwise [].
Do not introduce external cross-references or lexical definitions not supplied by the frozen evidence. Existing Observer work is input to inspect, not a final grammatical authority.`);
      units.push(assembleCourseUnit(planned.value, authored.value)); authorRuns.push(authored.run);
    }
    await frozenFile(job, architecturePath, JSON.stringify(architecture));
    const draft = { schema: "cgv.course-draft", schemaVersion: 1, bookId: inputs.source.bookId,
      sourceFingerprint: inputs.source.fingerprint, sectionTitles: titles.value.titles, units };
    const draftPath = join(job.directory, "draft.json");
    await frozenFile(job, draftPath, JSON.stringify(draft));
    const mechanicalProblems = courseDraftProblems(draft, architecture, inputs.source);
    if (mechanicalProblems.length) throw new Error(`Draft source checks: ${mechanicalProblems.join(" ")}`);
    const review = await agent(job, "independent-reading", reviewSchema,
      `Independently verify the exact draft at ${draftPath} against ${architecturePath}, the frozen source and method. You did not author these claims.
Check source fidelity, whole-unit thought-flow, all 21 domain dispositions, actual connections/participants/voice/time, the difference between author assertions and deductions, preserved textual tension, and the absence of imported theology, debates or unsupported lexical/historical claims. Challenge source-free headings and conclusions.
Check that explanatory units are concise yet retain fuller reasoning. You cannot certify rendered-slide fit from text alone. suitableDraft is a semantic reading judgment, not a release gate. Quote and reference every finding. No findings requires an honest checkedScope and evidenceChecks; do not claim perfection.`);
    const reviewProblems = courseReviewProblems(review.value, inputs.source, draft);
    if (reviewProblems.length) throw new Error(reviewProblems.join(" "));
    const pkg = { schema: "cgv.course-package", schemaVersion: 1, source: inputs.source, architecture, draft,
      review: { ...review.value, uncertainties: [...boundaryReview.value.uncertainties, ...review.value.uncertainties] },
      verification: { mechanicalProblems, layoutReviewed: false, releaseStatus: "NOT_RELEASED",
        methodSha256: hash(method), reviewedDraftSha256: hash(JSON.stringify(draft)), authorRun: authorRuns.join(","), reviewerRun: review.run,
        workflowSha256: job.workflowHash, models: { architecture: job.workflow.architectureModel, writer: job.workflow.writerModel, reviewer: job.workflow.architectureModel } },
      billing: job.billing, evidence: { advisory: inputs.advisory, alignment: inputs.alignment, advisoryManifest: inputs.advisoryManifest,
        sourceReadiness: inputs.sourceReadiness, observerInput: {
        ...observerAudit, readerReport: reading.value, readerRun: reading.run } } };
    assertCommittedInputs(job.bookId, inputs.source.datasetVersion);
    const refreshed = await sources.loadCourseInputs(job.bookId);
    if (refreshed.source.fingerprint !== inputs.source.fingerprint || hash(JSON.stringify(refreshed.source)) !== hash(JSON.stringify(inputs.source))) throw new Error("Published sources or their consumer evidence changed during generation; regenerate against the new revision.");
    if (hash(await readFile(methodPath, "utf8")) !== hash(method) || hash(JSON.stringify(await readCourseWorkflow(methodRoot, root, assertRuntimeConnected()))) !== job.workflowHash) throw new Error("The method or agent configuration changed during generation; regenerate against the new revision.");
    await assertFrozen(job);
    if (job.cancelled) throw new Error("Generation cancelled.");
    await writeFile(join(job.directory, "course-package.json"), JSON.stringify(pkg, null, 2));
    job.result = pkg;
    job.stage = review.value.suitableDraft && !review.value.findings.some(f => f.blocksDraft) ? "draft-created" : "needs-review";
  } catch (error) {
    job.stage = job.cancelled ? "cancelled" : "failed";
    job.error = error instanceof Error ? error.message : String(error);
  }
}

async function body(request) {
  let text = "";
  for await (const chunk of request) {
    text += chunk;
    if (text.length > 8_000_000) throw new Error("Request is too large.");
  }
  return JSON.parse(text || "{}");
}

function assertCommittedInputs(bookId, expectedCommit) {
  const dataDir = resolveCgvDataPath(root);
  const git = (...args) => execFileSync("git", ["-C", dataDir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  if (git("rev-parse", "HEAD") !== expectedCommit) throw new Error("The selected dataset changed. Refresh its catalog and restart the course service.");
  for (const path of [`bibles/LBF/${bookId}.lbf.md`, `bibles/LBF/alignments/${bookId}.alignment.json`, `advisories/macula/${bookId}.macula-advisory.json`]) {
    git("cat-file", "-e", `HEAD:${path}`);
    git("diff", "--exit-code", "HEAD", "--", path);
  }
  const manifest = `advisories/macula/${bookId}.macula-advisory.manifest.json`;
  git("cat-file", "-e", `HEAD:${manifest}`); git("diff", "--exit-code", "HEAD", "--", manifest);
}
const service = httpServer(async (request, response) => {
  const send = (status, value) => { response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }); response.end(JSON.stringify(value)); };
  // This local process cannot be driven from an unrelated web origin.
  const origin = request.headers.origin;
  const trustedHosts = ["localhost", "127.0.0.1"].flatMap(host => [1423, port].map(p => `${host}:${p}`));
  if (!trustedHosts.includes(request.headers.host) || (origin && !trustedHosts.some(host => origin === `http://${host}`))) return send(403, { error: "Untrusted local origin." });
  const path = new URL(request.url, "http://127.0.0.1").pathname;
  try {
    if (request.method === "GET" && path === "/api/cgv-course/service") {
      let available = true;
      let issue = "";
      let models, execution;
      try { const workflow = await readCourseWorkflow(methodRoot, root, assertRuntimeConnected()); models = { architecture: workflow.architectureModel, writer: workflow.writerModel };
        execution = workflow.config.execution ?? "project-api";
        await readFile(methodPath); }
      catch (error) { available = false; issue = error instanceof Error ? error.message : "The CGV agent workflow is unavailable."; }
      return send(200, { available, issue, runtime: execution === "authorized-gpt-task" ? "authorized-gpt-task" : "translation-project-openai", execution, models, releaseStatus: "NOT_RELEASED" });
    }
    if (request.method === "POST" && path === "/api/cgv-course/jobs") {
      const input = await body(request);
      if (!core.isReaderBookId(input.bookId)) return send(400, { error: "Unknown book." });
      if (input.observer && (typeof input.observer !== "object" || Array.isArray(input.observer) || input.observer.book !== core.workshopStorageSlug(input.bookId)
        || !input.observer.data || Object.keys(input.observer.data).some(key => !core.progressKeysForBook(input.bookId).some(entry => entry.key === key)))) {
        return send(400, { error: "Observer input belongs to another book or contains unsupported storage keys." });
      }
      if (input.datasetVersion !== core.CGV_DATASET_PROVENANCE.gitCommit) return send(409, { error: "The application and service select different dataset versions. Refresh both before generating." });
      const active = [...jobs.values()].find(j => j.bookId === input.bookId && !finished(j));
      if (active) return send(202, { id: active.id, stage: active.stage });
      const inputs = await sources.loadCourseInputs(input.bookId);
      assertCommittedInputs(input.bookId, input.datasetVersion);
      assertRuntimeConnected();
      if (startingJob || [...jobs.values()].some(j => !finished(j) || j.child)) return send(429, { error: "Another course is already being drafted. Finish or stop it first." });
      startingJob = true;
      try {
        const directory = await mkdtemp(join(tmpdir(), "cgv-course-"));
        const job = { id: randomUUID(), bookId: input.bookId, datasetVersion: input.datasetVersion, directory,
          stage: "preparing", cancelled: false, result: null, child: null, lastAccess: Date.now(), frozenFiles: new Map() };
        jobs.set(job.id, job);
        void produce(job, inputs, input.observer ?? null);
        return send(202, { id: job.id, stage: job.stage });
      } finally { startingJob = false; }
    }
    if (request.method === "POST" && path === "/api/cgv-course/import") {
      if (startingJob || [...jobs.values()].some(job => !finished(job) || job.child)) return send(409, { error: "Finish or stop the active course job before importing a saved proposal." });
      const pkg = await body(request);
      if (!core.isReaderBookId(pkg.source?.bookId)) return send(400, { error: "Unknown book in the course proposal." });
      const workflow = await readCourseWorkflow(methodRoot, root, assertRuntimeConnected());
      const inputs = await sources.loadCourseInputs(pkg.source.bookId);
      assertCommittedInputs(pkg.source.bookId, inputs.source.datasetVersion);
      const problems = courseImportProblems(pkg, inputs.source, { methodSha256: hash(await readFile(methodPath, "utf8")),
        sourceEvidenceSha256: hash(apiSourceEvidence(courseEvidenceView(inputs))),
        workflowSha256: hash(JSON.stringify(workflow)), model: workflow.connection.model, reasoning: workflow.connection.reasoning });
      if (problems.length) return send(422, { error: problems.join(" ") });
      const directory = await mkdtemp(join(tmpdir(), "cgv-course-"));
      await writeFile(join(directory, "course-package.json"), JSON.stringify(pkg, null, 2));
      const job = { id: randomUUID(), bookId: inputs.source.bookId, datasetVersion: inputs.source.datasetVersion, directory,
        stage: pkg.review.suitableDraft && !pkg.review.findings.some(finding => finding.blocksDraft) ? "draft-created" : "needs-review",
        cancelled: false, result: pkg, child: null, lastAccess: Date.now(), frozenFiles: new Map(), billing: pkg.billing };
      jobs.set(job.id, job);
      return send(201, { id: job.id, stage: job.stage });
    }
    const match = /^\/api\/cgv-course\/jobs\/([a-f0-9-]+)(\/(?:cancel|gpt-task))?$/.exec(path);
    if (match) {
      const job = jobs.get(match[1]);
      if (!job) return send(404, { error: "Job not found in this service session." });
      job.lastAccess = Date.now();
      if (match[2] === "/gpt-task") {
        if (request.method === "GET") return send(200, { task: publicGptTask(job), stage: job.stage });
        if (request.method === "POST") { await assertFrozen(job); acceptGptTask(job, await body(request)); return send(200, { accepted: true }); }
      }
      if (request.method === "POST" && match[2] === "/cancel") { if (!finished(job)) { job.cancelled = true; stopChild(job); cancelGptTask(job); job.stage = "cancelled"; } return send(200, { stage: job.stage }); }
      if (request.method === "GET" && !match[2]) return send(200, { id: job.id, bookId: job.bookId, datasetVersion: job.datasetVersion,
        stage: job.stage, error: job.error, findings: job.findings, billing: job.billing, awaitingGptTask: Boolean(job.pendingTask), result: job.result });
    }
    send(404, { error: "Unknown course-service route." });
  } catch (error) { send(422, { error: error instanceof Error ? error.message : String(error) }); }
});
const cleanup = setInterval(async () => {
  for (const [id, job] of jobs) if (finished(job) && !job.child && Date.now() - job.lastAccess > 24 * 60 * 60 * 1000) {
    try { await rm(job.directory, { recursive: true, force: true }); jobs.delete(id); }
    catch { console.error(`Course ${id}: temporary job cleanup failed.`); }
  }
}, 60 * 60 * 1000);
cleanup.unref();
service.listen(port, "127.0.0.1", () => console.log(`CGV course service: http://127.0.0.1:${port} · CGV agent workflow · proposals NOT_RELEASED`));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, async () => {
  clearInterval(cleanup);
  for (const job of jobs.values()) { job.cancelled = true; stopChild(job); cancelGptTask(job); }
  service.close(); await vite.close(); process.exit(0);
});
