import assert from "node:assert/strict";
import test from "node:test";
import {
  assembleCourseUnit, buildCourseSource, courseDraftProblems, courseReviewProblems,
  architectureProblems, renderCourseHtml, renderCourseMarkdown, sourcePieces, unitPlanProblems,
  type CourseArchitecture, type CoursePackage, type UnitPlan, type WriterProse
} from "./course-document.ts";
import { courseAlignmentWitness, courseTokenWitness } from "./course-evidence.ts";

/** Deliberately synthetic prose, not canonical Scripture or a proposed CGV course. */
function fixture(): CoursePackage {
  const source = buildCourseSource({ bookId: "fixture", title: "Prueba", datasetVersion: "a".repeat(40), fingerprint: "b".repeat(64),
    verses: [{ chapter: 1, verse: 1, text: "Texto *sintético* primero." }, { chapter: 1, verse: 2, text: "Otra frase ficticia." }],
    morphology: [{ tokenId: "synthetic-1", surface: "forma ficticia", code: "FIXTURE", description: "Descripción ficticia." }],
    witnesses: [{ id: "word:synthetic-1", kind: "source-token", references: ["1:1"], sourceIds: ["fixture-1"], anchors: [{ start: 1, end: 1 }] },
      { id: "macula:fixture-2", kind: "macula-node", references: ["1:2"], sourceIds: ["fixture-2"], anchors: [{ start: 4, end: 6 }] }] });
  const span = (start: number, end: number) => ({ start, end, role: "local" as const });
  const plan: UnitPlan = { unitId: "u1", summary: "Dos frases ficticias en orden.",
    observations: Array.from({ length: 21 }, (_, i) => ({ domain: i + 1, disposition: "observed", finding: "Observación ficticia.", evidence: [span(1, 3)], witnessIds: ["word:synthetic-1"],
      examined: [span(1, 6)], method: "Lectura ficticia de la unidad completa.", limitation: "" })),
    connections: [], phrases: [
      { id: "p1", start: 1, end: 3, depth: 0, contribution: "Primera frase ficticia.", evidence: [span(1, 3)], witnessIds: ["word:synthetic-1"] },
      { id: "p2", start: 4, end: 6, depth: 1, contribution: "Segunda frase ficticia.", evidence: [span(4, 6)], witnessIds: ["macula:fixture-2"] }
    ] };
  const architecture: CourseArchitecture = { units: [{ id: "u1", start: 1, end: 6, rationale: "Continuidad ficticia.", continuity: "Conserva ambas frases.", alternatives: [], evidence: [span(1, 6)], plan }],
    sections: [{ id: "h1", unitIds: ["u1"], rationale: "Un conjunto ficticio.", evidence: [span(1, 6)] }] };
  const prose: WriterProse = { unitId: "u1", explanations: plan.phrases.map((p, i) => ({ movementId: p.id, slides: [{ text: i ? "Esta segunda frase continúa la primera." : "La primera frase presenta el comienzo ficticio.",
    kind: "explicit", reasoning: "Razón ficticia para probar la trazabilidad.", limitation: "", evidence: [span(p.start, p.end)],
    witnessIds: p.witnessIds, morphologyIds: i ? [] : ["synthetic-1"] }] })) };
  return { schema: "cgv.course-package", schemaVersion: 1, source, architecture,
    draft: { schema: "cgv.course-draft", schemaVersion: 1, bookId: source.bookId, sourceFingerprint: source.fingerprint,
      sectionTitles: [{ id: "h1", title: "La secuencia de las frases ficticias." }], units: [assembleCourseUnit(plan, prose)] },
    review: { suitableDraft: true, findings: [], uncertainties: [], checkedScope: "Las dos frases de la prueba.", evidenceChecks: [span(1, 6)] },
    verification: { mechanicalProblems: [], layoutReviewed: false, releaseStatus: "NOT_RELEASED", methodSha256: "c".repeat(64), reviewedDraftSha256: "d".repeat(64), authorRun: "writer-1", reviewerRun: "reader-2" } };
}

test("the source retains supplied-word markup and derives exact verse-local display spans", () => {
  const { source } = fixture();
  assert.equal(source.verses[0].sourceText, "Texto *sintético* primero.");
  assert.equal(source.verses[0].text, "Texto sintético primero.");
  assert.deepEqual(sourcePieces(source, { start: 2, end: 4 }), [
    { reference: "1:1", text: "sintético primero." }, { reference: "1:2", text: "Otra" }
  ]);
  assert.throws(() => sourcePieces(source, { start: 0, end: 4 }), /outside/);
});

test("complete LPF-bound architecture, handoff and authored prose pass the mechanical checks", () => {
  const p = fixture();
  assert.deepEqual(courseDraftProblems(p.draft, p.architecture, p.source), []);
  assert.deepEqual(courseReviewProblems(p.review, p.source), []);
});

test("architecture must cover every source word and H1 must preserve consecutive H2 order", () => {
  const p = fixture(); p.architecture.units[0].start = 2;
  assert.ok(architectureProblems(p.architecture, p.source).some(s => /gap/.test(s)));
  p.architecture.units[0].start = 1; p.architecture.sections[0].unitIds = ["missing"];
  assert.ok(architectureProblems(p.architecture, p.source).some(s => /consecutive/.test(s)));
});

test("the writer cannot change Arquitecto's summary, frozen phrase plan or observations", () => {
  const p = fixture(); p.draft.units[0].summary = "Another title";
  assert.ok(courseDraftProblems(p.draft, p.architecture, p.source).some(s => /handoff/.test(s)));
  assert.throws(() => assembleCourseUnit(p.architecture.units[0].plan!, { unitId: "u1", explanations: [] }), /frozen phrase/);
  const q = fixture(); q.draft.units[0].movements[0].depth = 2;
  assert.ok(courseDraftProblems(q.draft, q.architecture, q.source).some(s => /frozen outline/.test(s)));
});

test("verse-level teaching phrases cannot cross verse boundaries", () => {
  const p = fixture(); const plan = p.architecture.units[0].plan!;
  plan.phrases = [{ ...plan.phrases[0], end: 6 }];
  assert.ok(unitPlanProblems(plan, p.architecture.units[0], p.source).some(s => /verse boundary/.test(s)));
  assert.deepEqual(unitPlanProblems(plan, p.architecture.units[0], p.source, { allowVerseCrossing: true }), []);
});

test("quotes must match their declared LPF span, even if those words occur elsewhere", () => {
  const p = fixture(); p.draft.units[0].movements[0].slides[0].text = "Dice «Otra frase ficticia.».";
  assert.ok(courseDraftProblems(p.draft, p.architecture, p.source).some(s => /declared LPF evidence span/.test(s)));
});

test("claims need original witnesses, valid native morphology and their own local support", () => {
  const p = fixture(); const slide = p.draft.units[0].movements[0].slides[0];
  slide.witnessIds = ["invented-node"];
  assert.ok(courseDraftProblems(p.draft, p.architecture, p.source).some(s => /explanatory claim/.test(s)));
  slide.witnessIds = ["word:synthetic-1"]; slide.morphologyIds = ["invented-form"];
  assert.ok(courseDraftProblems(p.draft, p.architecture, p.source).some(s => /morphology/.test(s)));
  slide.morphologyIds = []; slide.evidence = [{ start: 4, end: 6, role: "context" }];
  assert.ok(courseDraftProblems(p.draft, p.architecture, p.source).some(s => /explanatory claim/.test(s)));
});

test("a different Bible or source revision cannot enter course output", () => {
  const p = fixture(); p.source.bibleVersion = "RV1909" as "LPF";
  assert.throws(() => renderCourseHtml(p), /LPF/);
  const q = fixture(); q.draft.sourceFingerprint = "outdated";
  assert.throws(() => renderCourseMarkdown(q), /immutable LPF/);
});

test("vacuous and contradictory independent readings cannot authorize draft export", () => {
  const p = fixture(); p.review.checkedScope = ""; p.review.evidenceChecks = [];
  assert.throws(() => renderCourseMarkdown(p), /independent review/);
  const q = fixture(); q.review.findings.push({ reference: "Prueba 1:1", quote: "Texto", quoteFrom: "lpf", evidence: [{ start: 1, end: 1 }], issue: "Corrección de prueba.", blocksDraft: true });
  assert.ok(courseReviewProblems(q.review, q.source).some(s => /contradicts/.test(s)));
  assert.throws(() => renderCourseHtml(q, true), /blocking findings/);
  assert.match(renderCourseHtml(q, false, true), /REQUIERE CORRECCIONES/);
});

test("authorship and independent review cannot share the same run", () => {
  const p = fixture(); p.verification.reviewerRun = p.verification.authorRun;
  assert.throws(() => renderCourseMarkdown(p), /independent review/);
});

test("rendered notes put references and full verses first, indent comments, and retain native parsing", () => {
  const p = fixture(); const md = renderCourseMarkdown(p); const html = renderCourseHtml(p, true);
  assert.match(md, /# Prueba 1:1–1:2 — La secuencia/);
  assert.ok(md.indexOf("#### Prueba 1:1") < md.indexOf("- **"));
  assert.ok(md.indexOf("*«Texto sintético primero.»*") < md.indexOf("La primera frase presenta"));
  assert.match(md, /\n    La primera frase presenta/);
  assert.match(html, /class="morph"><summary>forma ficticia · FIXTURE/);
  assert.match(html, /morph-print/); assert.match(html, /NOT_RELEASED/);
  for (const label of ["Observación.", "Por qué.", "Explicación."]) assert.ok(!html.includes(label));
  assert.equal(p.verification.layoutReviewed, false);
});

test("HTML escapes arbitrary prose instead of executing it", () => {
  const p = fixture(); p.draft.units[0].movements[0].slides[0].text = '<script>alert("fixture")</script>';
  const html = renderCourseHtml(p);
  assert.ok(!html.includes("<script>")); assert.ok(html.includes("&lt;script&gt;"));
});

test("bare Escriba emphasis renders while arbitrary markup stays escaped", () => {
  const pkg = fixture();
  pkg.draft.units[0].movements[0].slides[0].text = "Palabra <u>destacada</u> y <u onclick=bad>atributos</u> <script>bad()</script>.";
  const html = renderCourseHtml(pkg), markdown = renderCourseMarkdown(pkg);
  assert.ok(html.includes("<u>destacada</u>"));
  assert.ok(markdown.includes("<u>destacada</u>"));
  assert.ok(!html.includes("<u onclick")); assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;u onclick=bad&gt;")); assert.ok(markdown.includes("&lt;script&gt;"));
});

test("a source token elsewhere in the same verse cannot support the claimed phrase", () => {
  const p = fixture(); const slide = p.draft.units[0].movements[0].slides[0];
  slide.evidence = [{ start: 2, end: 3, role: "local" }];
  assert.ok(courseDraftProblems(p.draft, p.architecture, p.source).some(s => /explanatory claim/.test(s)));
  slide.witnessIds = ["lpf:2"]; slide.morphologyIds = [];
  assert.deepEqual(courseDraftProblems(p.draft, p.architecture, p.source), []);
});

test("a withheld native structural witness cannot establish an LPF grammatical claim", () => {
  const p = fixture();
  p.source.witnesses!.find(w => w.id === "macula:fixture-2")!.usable = false;
  assert.ok(courseDraftProblems(p.draft, p.architecture, p.source).some(s => /untraceable|explanatory claim/.test(s)));
});

test("native morphology must be attached through its own aligned source-token witness", () => {
  const p = fixture(); const slide = p.draft.units[0].movements[1].slides[0];
  slide.morphologyIds = ["synthetic-1"]; slide.witnessIds = ["macula:fixture-2", "word:synthetic-1"];
  assert.ok(courseDraftProblems(p.draft, p.architecture, p.source).some(s => /morphology/.test(s)));
});

test("closed observation dispositions distinguish checked absence, textual uncertainty and unfinished work", () => {
  const p = fixture(); const plan = p.architecture.units[0].plan!; const row = plan.observations[0];
  row.disposition = "checked" as typeof row.disposition; row.evidence = []; row.witnessIds = [];
  assert.ok(unitPlanProblems(plan, p.architecture.units[0], p.source).some(s => /invalid disposition/.test(s)));
  row.disposition = "checked-absent"; row.examined = [{ start: 1, end: 3 }];
  assert.ok(unitPlanProblems(plan, p.architecture.units[0], p.source).some(s => /examined scope/.test(s)));
  row.examined = [{ start: 1, end: 6 }];
  assert.deepEqual(unitPlanProblems(plan, p.architecture.units[0], p.source), []);
  row.disposition = "unresolved"; row.limitation = "Lecturas ficticias que esta evidencia no decide.";
  assert.ok(unitPlanProblems(plan, p.architecture.units[0], p.source).some(s => /exact evidence/.test(s)));
  row.disposition = "evidence-unavailable";
  assert.ok(unitPlanProblems(plan, p.architecture.units[0], p.source).some(s => /unfinished/.test(s)));
});

test("independent reading must cover the whole source and bind each quotation to its own evidence", () => {
  const p = fixture(); p.review.evidenceChecks = [{ start: 1, end: 3 }];
  assert.ok(courseReviewProblems(p.review, p.source, p.draft).some(s => /complete reviewed source/.test(s)));
  p.review.evidenceChecks = [{ start: 1, end: 6 }]; p.review.suitableDraft = false;
  p.review.findings = [{ reference: "Prueba 1:2", quote: "Texto", quoteFrom: "lpf", issue: "Hallazgo ficticio.", blocksDraft: true, evidence: [{ start: 1, end: 1 }] }];
  assert.ok(courseReviewProblems(p.review, p.source, p.draft).some(s => /reference/.test(s)));
  p.review.findings[0].reference = "Prueba 1:1"; p.review.findings[0].quote = "Not in the source";
  assert.ok(courseReviewProblems(p.review, p.source, p.draft).some(s => /quotes words absent/.test(s)));
  p.review.findings[0].quoteFrom = "proposal"; p.review.findings[0].quote = "A never-written proposal";
  assert.ok(courseReviewProblems(p.review, p.source, p.draft).some(s => /exact proposal/.test(s)));
  p.review.findings[0].quote = p.draft.units[0].summary;
  assert.deepEqual(courseReviewProblems(p.review, p.source, p.draft), []);
});

test("published target offsets bind exact LPF words across supplied-word markup without guessed repair", () => {
  const p = fixture(); const unit = { unitId: "synthetic-target", surface: "sintético", charStart: 7, charEnd: 16, canonicalSourceTokenIds: ["canonical-synthetic"] };
  const target = courseAlignmentWitness(p.source, "1:1", unit);
  assert.deepEqual(target.anchors, [{ start: 2, end: 2, role: "local" }]);
  assert.equal(target.targets![0].charStart, 7);
  const token = courseTokenWitness("word:synthetic", ["canonical-synthetic"], [target], "source-token");
  assert.deepEqual(token.anchors, target.anchors);
  assert.throws(() => courseAlignmentWitness(p.source, "1:1", { ...unit, charStart: 8 }), /exact target span/);
  assert.throws(() => courseAlignmentWitness(p.source, "1:1", { ...unit, charStart: 0, charEnd: 4 }), /source publisher/);
});

test("LPF quotations can cross verse boundaries only within one continuous evidence range", () => {
  const { source, review } = fixture();
  const check = (quote: string, evidence = [{ start: 2, end: 5 }]) =>
    courseReviewProblems({ ...review, findings: [{ reference: "Prueba 1:1–2", quote,
      quoteFrom: "lpf", issue: "Observación ficticia", blocksDraft: false, evidence }] }, source);
  assert.deepEqual(check("*sintético* primero. Otra frase"), []);
  assert.deepEqual(check("primero. Otra"), []);
  for (const quote of ["sintético Otra", "Otra primero.", "primero Otra", "Texto sintético", "***"]) {
    assert.match(check(quote).join(" "), /Prueba 1:1–2.*quotes words absent/);
  }
  assert.match(check("primero. Otra", [{ start: 3, end: 3 }, { start: 4, end: 4 }]).join(" "), /quotes words absent/);
  assert.match(check("sintético Otra", [{ start: 2, end: 2 }, { start: 4, end: 4 }]).join(" "), /quotes words absent/);
});
