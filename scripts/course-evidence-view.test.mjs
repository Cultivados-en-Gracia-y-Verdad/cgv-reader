import assert from "node:assert/strict";
import test from "node:test";
import { courseEvidenceView } from "./course-evidence-view.mjs";

test("the compact reading view preserves source order, exact word IDs and withheld-witness limits", () => {
  const input = { source: { title: "Synthetic", datasetVersion: "a".repeat(40), fingerprint: "b".repeat(64),
    verses: [{ chapter: 1, verse: 1, text: "Synthetic fixture." }],
    words: [{ n: 1, reference: "1:1", start: 0, end: 9 }, { n: 2, reference: "1:1", start: 10, end: 18 }],
    morphology: [{ tokenId: "fixture", surface: "native fixture", code: "FIXTURE" }],
    witnesses: [{ id: "word:fixture", anchors: [], usable: false }, { id: "macula:g1", kind: "macula-node", anchors: [{ start: 1, end: 1 }, { start: 2, end: 2 }], usable: false }],
    dataLimitations: ["Synthetic connection gap."] }, advisory: { schema: "macula-advisory", structuralEvidence: { g1: { labels: { class: "synthetic" }, children: ["fixture"] } } } };
  const view = courseEvidenceView(input);
  assert.match(view, /1=Synthetic \| 2=fixture\./); assert.match(view, /WITHHELD WORD \/ DO NOT CITE/);
  assert.match(view, /macula:g1.*LPF 1–2.*WITHHELD \/ DO NOT CITE/);
  assert.ok(view.includes("Synthetic connection gap."));
});

test("lexical exceptions retain distinct LPF and native verse references outside the witness list", () => {
  const view = courseEvidenceView({ source: { words: [], verses: [] }, advisory: {},
    sourceReadiness: { lexicalReview: { gaps: [{ reference: "Fixture 1:1", surface: "example", unitId: "u1",
      coverage: "absent", kind: "boundary", sourceVerse: "1:2", candidate: "test", reason: "Synthetic." }] } } });
  assert.match(view, /Unreviewed lexical comparisons · DO NOT CITE/);
  assert.match(view, /Fixture 1:1 «example».*possible SBLGNT 1:2 test/);
  assert.doesNotMatch(view, /word:u1/);
});
