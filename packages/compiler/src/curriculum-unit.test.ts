import assert from "node:assert/strict";
import test from "node:test";
import { renderCurriculumUnit, validateCurriculumDraft, type UnitDraft, type UnitEvidence } from "./curriculum-unit.ts";

const evidence: UnitEvidence = {
  schema: "cgv.curriculum-unit-evidence", schemaVersion: 1, bookId: "fixture", title: "Fixture",
  scope: { chapter: 1, verseStart: 1, verseEnd: 1 }, provenance: { datasetCommit: "a".repeat(40) },
  verses: [{ chapter: 1, verse: 1, text: "Only *synthetic* fixture text." }], context: [],
  structuralEvidence: { tokens: [{ tokenId: "fixture-token" }] }
};

function draft(): UnitDraft {
  return { schema: "cgv.curriculum-unit-draft", schemaVersion: 1, bookId: "fixture", datasetCommit: "a".repeat(40),
    scope: { ...evidence.scope }, summary: "Fixture summary", localPurpose: "Fixture purpose", context: "Fixture context",
    movements: [{ reference: "1:1", quote: "synthetic fixture text", depth: 0, central: true,
      observation: "Observation of «synthetic fixture text».", reasoning: "Fixture reasoning", explanation: "Fixture explanation", tokenIds: ["fixture-token"] }],
    crossReferences: [], synthesis: "Fixture synthesis", authorship: "AI draft; independent verification required" };
}

test("renders a sourced summary, reference, observation, reasoning and explanation", () => {
  const result = renderCurriculumUnit(draft(), evidence);
  assert.match(result, /^## Fixture summary/);
  assert.match(result, /#### Fixture 1:1–1/);
  assert.match(result, /\*«Only synthetic fixture text\.»\*/);
  for (const label of ["Observación", "Por qué", "Explicación"]) assert.ok(result.includes(label));
});

test("rejects changed revision, altered quotation and untraceable analysis anchors", () => {
  const changed = draft(); changed.datasetCommit = "b".repeat(40);
  assert.ok(validateCurriculumDraft(changed, evidence).some(p => p.includes("revision")));
  const invented = draft(); invented.movements[0].quote = "Invented content";
  assert.throws(() => renderCurriculumUnit(invented, evidence), /Quotation does not match/);
  const missing = draft(); missing.movements[0].tokenIds = ["unknown-token"];
  assert.throws(() => renderCurriculumUnit(missing, evidence), /Untraceable/);
});

test("rejects Scripture invented inside explanatory prose", () => {
  const changed = draft(); changed.synthesis = "It says «words absent from the text».";
  assert.throws(() => renderCurriculumUnit(changed, evidence), /Unmatched Scripture fragment/);
});
