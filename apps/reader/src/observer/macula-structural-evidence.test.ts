import assert from "node:assert/strict";
import test from "node:test";
import { parseMaculaStructuralEvidence } from "./macula-structural-evidence.ts";

/** Deliberately synthetic: not canonical Scripture data. */
function fixture() {
  const word = (n: number) => ({ kind: "word", status: "mapped-anchor", trTokenId: `fixture.${n}`, maculaTerminalId: `fixture-source-${n}` });
  return {
    schema: "cgv.tr1894-structural-evidence", schemaVersion: 1,
    textAuthority: "Scrivener TR1894", morphologyProvider: "Robinson",
    canonicalOrder: ["fixture.1", "fixture.2"],
    tokens: [1, 2].map((n, i) => ({ tokenId: `fixture.${n}`, sequence: i, readerTokenId: `1:1:${n}`,
      canonicalSourceTokenId: `n9900100100${n}`, surface: `fixture-${n}`, morphology: n === 1 ? "V-PAI-1S" : "N-ASM" })),
    sentences: [{ candidateSentenceId: "fixture-sentence", roots: [{ kind: "group", status: "exact-candidate",
      candidateNodeId: "fixture-group", category: "cl", children: [word(2), word(1)] }] }],
    tokenCount: 2, treeChildOrderIsNotTextOrder: true
  };
}

test("preserves canonical order separately from a reordered syntax tree", () => {
  const parsed = parseMaculaStructuralEvidence(fixture());
  assert.deepEqual(parsed.canonicalOrder, ["fixture.1", "fixture.2"]);
  assert.equal(parsed.sentences[0].roots[0].kind, "group");
});

test("rejects missing, duplicated and unrecognized terminals", () => {
  for (const mutate of [
    (f: ReturnType<typeof fixture>) => f.sentences[0].roots[0].children.pop(),
    (f: ReturnType<typeof fixture>) => f.sentences[0].roots[0].children.push(f.sentences[0].roots[0].children[0]),
    (f: ReturnType<typeof fixture>) => { f.sentences[0].roots[0].children[0].trTokenId = "unknown"; }
  ]) {
    const f = fixture(); mutate(f);
    assert.throws(() => parseMaculaStructuralEvidence(f));
  }
});

test("rejects unresolved structures and semantic fields", () => {
  const unresolved = fixture();
  unresolved.sentences[0].roots[0].status = "hold-token-disagreement";
  assert.throws(() => parseMaculaStructuralEvidence(unresolved));
  const semantic = fixture();
  Object.assign(semantic.tokens[0], { gloss: "not permitted" });
  assert.throws(() => parseMaculaStructuralEvidence(semantic), /unsupported structural field/);
});

test("rejects silently changed order, authority and schema", () => {
  for (const change of [{ canonicalOrder: ["fixture.2", "fixture.1"] }, { morphologyProvider: "other" }, { schemaVersion: 2 }, { treeChildOrderIsNotTextOrder: false }]) {
    assert.throws(() => parseMaculaStructuralEvidence({ ...fixture(), ...change }));
  }
});
