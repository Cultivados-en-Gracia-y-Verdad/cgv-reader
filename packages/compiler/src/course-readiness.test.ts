import assert from "node:assert/strict";
import test from "node:test";
import { assessCourseReadiness, type ReadinessInput } from "./course-readiness.ts";

function facts(): ReadinessInput {
  return { bookId: "fixture", datasetVersion: "a".repeat(40), lpfAvailable: true, alignmentAvailable: true,
    verses: [{ chapter: 1, verse: 1 }, { chapter: 1, verse: 2 }], expectedCanonicalTokens: 3,
    alignedCanonicalTokenIds: ["source-a", "source-b", "source-c"], advisory: {
      schemaVersion: 2, targetText: {}, structuralEvidence: { tokens: [
        { readerTokenId: "1:1:1", canonicalSourceTokenId: "source-a" },
        { readerTokenId: "1:1:2", canonicalSourceTokenId: "source-b" },
        { readerTokenId: "1:2:1", canonicalSourceTokenId: "source-c" }
      ] }
    } };
}

test("source readiness requires LPF and its published alignment, without fallback", () => {
  assert.equal(assessCourseReadiness({ ...facts(), lpfAvailable: false }).status, "missing-lpf");
  assert.equal(assessCourseReadiness({ ...facts(), alignmentAvailable: false }).status, "missing-alignment");
});

test("a missing or outdated advisory blocks course generation, not reading", () => {
  assert.equal(assessCourseReadiness({ ...facts(), advisory: null }).status, "missing-macula");
  const result = assessCourseReadiness({ ...facts(), error: "LPF checksum mismatch" });
  assert.equal(result.status, "invalid-macula");
  assert.equal(result.canDraftBook, false);
});

test("an unsupported structural format is identified rather than silently adapted", () => {
  const result = assessCourseReadiness({ ...facts(), error: "Unsupported MACULA structural schema", unsupportedSchema: true });
  assert.equal(result.status, "unsupported-macula");
  assert.equal(result.canDraftBook, false);
});

test("legacy hints and two-verse pilots cannot be labeled book-ready", () => {
  assert.equal(assessCourseReadiness({ ...facts(), advisory: { schemaVersion: 1 } }).status, "partial-macula");
  const input = facts();
  input.advisory!.structuralEvidence!.tokens.pop();
  const result = assessCourseReadiness(input);
  assert.equal(result.canDraftBook, false);
  assert.equal(result.coveredVerses, 1);
});

test("one token per verse does not prove a complete canonical inventory", () => {
  const input = facts();
  input.advisory!.structuralEvidence!.tokens.splice(1, 1);
  const result = assessCourseReadiness(input);
  assert.equal(result.coveredVerses, 2);
  assert.equal(result.canDraftBook, false);
  assert.ok(result.issues.some(issue => issue.includes("canonical source tokens")));
});

test("unknown inventory and out-of-book tokens fail closed", () => {
  assert.equal(assessCourseReadiness({ ...facts(), expectedCanonicalTokens: null }).canDraftBook, false);
  const input = facts();
  input.advisory!.structuralEvidence!.tokens[0].readerTokenId = "9:9:1";
  assert.equal(assessCourseReadiness(input).status, "invalid-macula");
});

test("matched complete evidence permits drafting, without making a release claim", () => {
  const result = assessCourseReadiness(facts());
  assert.equal(result.status, "ready");
  assert.equal(result.canDraftBook, true);
  assert.equal("releaseStatus" in result, false);
});

test("validated whole native evidence permits only an explicitly limited review draft", () => {
  const input = facts();
  const result = assessCourseReadiness({ ...input, advisory: null,
    nativePublication: { references: ["1:1", "1:2"], tokenCount: 4, linkedNativeTokens: 2, unmappedCanonicalTokens: 1, warnings: ["Native source; declared bridge gaps."] } });
  assert.equal(result.status, "ready-for-review"); assert.equal(result.canDraftBook, true);
  assert.equal(result.evidenceBasis, "SBLGNT"); assert.deepEqual(result.warnings, ["Native source; declared bridge gaps."]);
  assert.deepEqual(result.nativeInventory, { tokens: 4, linkedToLpf: 2, unlinked: 2 });
  assert.deepEqual(result.canonicalInventory, { tokens: 3, bridged: 2, unbridged: 1 });
  assert.equal(result.expectedTokens, 3); assert.equal(result.coveredTokens, 2);
  assert.equal("releaseStatus" in result, false);
});

test("a native excerpt or changed source binding still blocks whole-book drafting", () => {
  const input = facts();
  assert.equal(assessCourseReadiness({ ...input, advisory: null, nativePublication: { references: ["1:1"], tokenCount: 1, linkedNativeTokens: 1, unmappedCanonicalTokens: 2, warnings: [] } }).canDraftBook, false);
  assert.equal(assessCourseReadiness({ ...input, error: "checksum mismatch", nativePublication: { references: ["1:1", "1:2"], tokenCount: 3, linkedNativeTokens: 2, unmappedCanonicalTokens: 1, warnings: [] } }).canDraftBook, false);
});
