import test from "node:test";
import assert from "node:assert/strict";
import { buildCourseSource, assembleCourseUnit } from "../packages/compiler/src/course-document.ts";
import { courseImportProblems, courseJsonHash } from "./course-package-import.mjs";

/** Synthetic prose for import checks; never a Scripture dataset or a course. */
function fixture() {
  const source = buildCourseSource({ bookId: "fixture", title: "Ficticio", datasetVersion: "a".repeat(40), fingerprint: "b".repeat(64), verses: [{ chapter: 1, verse: 1, text: "Texto ficticio primero." }] });
  const evidence = [{ start: 1, end: 3, role: "local" }];
  const plan = { unitId: "u1", summary: "Resumen ficticio", connections: [],
    observations: Array.from({ length: 21 }, (_, i) => ({ domain: i + 1, disposition: "observed", finding: "Observación de prueba", evidence, witnessIds: ["lpf:1"], examined: evidence, method: "Prueba sintética", limitation: "" })),
    phrases: [{ id: "p1", start: 1, end: 3, depth: 0, contribution: "Frase de prueba", evidence, witnessIds: ["lpf:1"] }] };
  const architecture = { units: [{ id: "u1", start: 1, end: 3, rationale: "Prueba", evidence, continuity: "Texto de prueba", alternatives: [], plan }], sections: [{ id: "s1", unitIds: ["u1"], rationale: "Prueba", evidence }] };
  const unit = assembleCourseUnit(plan, { unitId: "u1", explanations: [{ movementId: "p1", slides: [{ text: "Una explicación ficticia.", kind: "explicit", evidence, reasoning: "Razón de prueba", limitation: "", witnessIds: ["lpf:1"], morphologyIds: [] }] }] });
  const draft = { schema: "cgv.course-draft", schemaVersion: 1, bookId: source.bookId, sourceFingerprint: source.fingerprint, sectionTitles: [{ id: "s1", title: "Título de prueba" }], units: [unit] };
  const review = { suitableDraft: true, findings: [], uncertainties: [], checkedScope: "Texto de prueba completo", evidenceChecks: evidence };
  const expected = { methodSha256: "c".repeat(64), workflowSha256: "d".repeat(64), sourceEvidenceSha256: "e".repeat(64), model: "gpt-6.2-sol", reasoning: "low" };
  const base = structuredClone({ source, architecture, draft }), findings = [];
  const common = { sourceEvidenceSha256: expected.sourceEvidenceSha256, methodSha256: expected.methodSha256 };
  const authorInput = { ...common, baseSourceSha256: courseJsonHash(base.source), baseArchitectureSha256: courseJsonHash(base.architecture), baseDraftSha256: courseJsonHash(base.draft), findingsSha256: courseJsonHash(findings) };
  const archOutput = { summaries: [{ unitId: "u1", summary: plan.summary }] }, proseOutput = { replacements: [] };
  const task = (stage, agentId, input, output) => ({ stage, run: agentId + "-run", agentId, input, output, model: expected.model, reasoning: expected.reasoning, authority: "local-orchestrator-reported" });
  const tasks = [task("architecture-correction", "architect", authorInput, archOutput),
    task("prose-correction", "writer", { ...authorInput, architectureCorrectionSha256: courseJsonHash(archOutput) }, proseOutput),
    task("independent-reading", "reviewer", { ...common, architectureSha256: courseJsonHash(architecture), draftSha256: courseJsonHash(draft) }, review)];
  const executionReceipts = tasks.map(t => ({ ...t, input: undefined, output: undefined, inputSha256: courseJsonHash(t.input), responseSha256: courseJsonHash(t.output),
    artifactSha256: courseJsonHash(t.stage === "architecture-correction" ? architecture : t.stage === "prose-correction" ? draft : review),
    ...(t.stage === "independent-reading" ? { reviewedDraftSha256: courseJsonHash(draft) } : {}) }));
  return { expected, pkg: { schema: "cgv.course-package", schemaVersion: 1, source, architecture, draft, review,
    verification: { releaseStatus: "NOT_RELEASED", layoutReviewed: false, mechanicalProblems: [], methodSha256: expected.methodSha256, workflowSha256: expected.workflowSha256, reviewedDraftSha256: courseJsonHash(draft), authorRun: "architect-run,writer-run", reviewerRun: "reviewer-run" },
    resumption: { base, findings, tasks, executionReceipts } } };
}

test("resume accepts an exact source-bound proposal while retaining NOT_RELEASED", () => {
  const { pkg, expected } = fixture(); assert.deepEqual(courseImportProblems(pkg, pkg.source, expected), []);
});

test("resume rejects source substitution, stale review, self-review and unsupported model receipts", () => {
  const checks = [
    [pkg => { pkg.source.datasetVersion = "changed"; }, /selected published source/],
    [pkg => { pkg.draft.units[0].movements[0].slides[0].text = "Changed after reading"; }, /exact draft/],
    [pkg => { pkg.resumption.tasks[2].agentId = "writer"; pkg.resumption.executionReceipts[2].agentId = "writer"; }, /identities must be unique/],
    [pkg => { pkg.resumption.executionReceipts[1].model = "another-model"; }, /selected model/],
    [pkg => { pkg.verification.releaseStatus = "RELEASED"; }, /cannot assert release/],
    [pkg => { delete pkg.resumption; }, /execution receipts/]
  ];
  for (const [mutate, pattern] of checks) { const { pkg, expected } = fixture(); const trusted = structuredClone(pkg.source); mutate(pkg); assert.match(courseImportProblems(pkg, trusted, expected).join(" "), pattern); }
});

test("resume binds actual author inputs, outputs, retained structure and execution authority", () => {
  const checks = [
    [pkg => { pkg.resumption.executionReceipts[0].inputSha256 = "f".repeat(64); }, /actual input/],
    [pkg => { pkg.resumption.executionReceipts[1].responseSha256 = "f".repeat(64); }, /actual input/],
    [pkg => { pkg.resumption.tasks[0].input.baseDraftSha256 = "f".repeat(64); pkg.resumption.executionReceipts[0].inputSha256 = courseJsonHash(pkg.resumption.tasks[0].input); }, /exact retained inputs/],
    [pkg => { pkg.architecture.units[0].plan.summary = "Unrecorded change"; pkg.draft.units[0].summary = "Unrecorded change"; }, /deterministic replay/],
    [pkg => { pkg.resumption.tasks[0].authority = "provider-attested"; }, /Unsupported.*authority/],
    [pkg => { pkg.resumption.executionReceipts[0].authority = "provider-attested"; }, /Unsupported.*authority/],
    [pkg => { pkg.resumption.tasks[0].run = pkg.resumption.tasks[1].run; }, /identities must be unique/],
    [pkg => { pkg.verification.authorRun = "writer-run"; }, /architect, writer and reviewer/],
    [pkg => { pkg.resumption.tasks.pop(); }, /separate reading task/]
  ];
  for (const [mutate, pattern] of checks) { const { pkg, expected } = fixture(); mutate(pkg); assert.match(courseImportProblems(pkg, pkg.source, expected).join(" "), pattern); }
});
