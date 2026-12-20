export interface LexicalReview {
  full: number; partial: number; absent: number; candidates: number;
  gaps: Array<{ unitId: string; reference: string; surface: string; coverage: "partial" | "absent";
    reason: string; kind: string; sourceVerse: string; candidate: string | null }>;
}

/** Application diagnostics, not Manager gate states or a release verdict. */
export interface CourseReadiness {
  bookId: string;
  datasetVersion: string;
  canDraftBook: boolean;
  status: "missing-lpf" | "missing-alignment" | "invalid-alignment" | "missing-macula" | "invalid-macula" | "unsupported-macula" | "partial-macula" | "ready" | "ready-for-review";
  issues: string[];
  coveredVerses: number;
  totalVerses: number;
  coveredTokens: number;
  expectedTokens: number | null;
  warnings?: string[];
  evidenceBasis?: "TR1894" | "SBLGNT";
  lexicalReview?: LexicalReview;
  nativeInventory?: { tokens: number; linkedToLpf: number; unlinked: number };
  canonicalInventory?: { tokens: number; bridged: number; unbridged: number };
}

export interface ReadinessInput {
  bookId: string;
  datasetVersion: string;
  lpfAvailable: boolean;
  alignmentAvailable: boolean;
  verses: Array<{ chapter: number; verse: number }>;
  expectedCanonicalTokens: number | null;
  alignedCanonicalTokenIds: string[];
  advisory: {
    schemaVersion: number;
    targetText?: unknown;
    structuralEvidence?: {
      tokens: Array<{ readerTokenId: string; canonicalSourceTokenId: string }>;
    };
  } | null;
  error?: string;
  unsupportedSchema?: boolean;
  errorStage?: "alignment" | "macula";
  nativePublication?: { lexicalReview?: CourseReadiness["lexicalReview"]; references: string[]; tokenCount: number; linkedNativeTokens: number; unmappedCanonicalTokens: number; warnings: string[] };
}

export function assessCourseReadiness(input: ReadinessInput): CourseReadiness {
  const result: CourseReadiness = {
    bookId: input.bookId, datasetVersion: input.datasetVersion, canDraftBook: false,
    status: "missing-lpf", issues: [], coveredVerses: 0, totalVerses: input.verses.length,
    coveredTokens: input.advisory?.structuralEvidence?.tokens.length ?? 0,
    expectedTokens: input.expectedCanonicalTokens
  };
  const fail = (status: CourseReadiness["status"], issue: string) => {
    result.status = status; result.issues.push(issue); return result;
  };
  if (!input.lpfAvailable) return fail("missing-lpf", "Published LPF is unavailable. Another Bible cannot substitute for the course text.");
  if (!input.alignmentAvailable) return fail("missing-alignment", "The matching published LPF alignment is unavailable.");
  if (input.error) return fail(input.errorStage === "alignment" ? "invalid-alignment" : input.unsupportedSchema ? "unsupported-macula" : "invalid-macula", input.error);
  if (input.nativePublication) {
    const native = input.nativePublication;
    const expected = new Set(input.verses.map(v => `${v.chapter}:${v.verse}`));
    result.coveredVerses = new Set(native.references.filter(ref => expected.has(ref))).size;
    result.coveredTokens = native.linkedNativeTokens;
    result.evidenceBasis = "SBLGNT";
    result.warnings = native.warnings;
    if (native.lexicalReview) result.lexicalReview = native.lexicalReview;
    if (!native.tokenCount || result.coveredVerses !== expected.size || native.references.some(ref => !expected.has(ref))
      || !Number.isSafeInteger(native.linkedNativeTokens) || native.linkedNativeTokens < 0 || native.linkedNativeTokens > native.tokenCount
      || native.linkedNativeTokens + native.unmappedCanonicalTokens !== input.expectedCanonicalTokens) return fail("partial-macula", "Published native MACULA evidence or its separate LPF/TR inventory is incomplete.");
    result.nativeInventory = { tokens: native.tokenCount, linkedToLpf: native.linkedNativeTokens, unlinked: native.tokenCount - native.linkedNativeTokens };
    result.canonicalInventory = { tokens: input.expectedCanonicalTokens!, bridged: native.linkedNativeTokens, unbridged: native.unmappedCanonicalTokens };
    result.status = "ready-for-review";
    result.canDraftBook = true;
    return result;
  }
  if (!input.advisory) return fail("missing-macula", "No MACULA advisory is published for this book in the selected dataset.");
  if (input.advisory.schemaVersion < 2 || !input.advisory.targetText) {
    return fail("partial-macula", "The advisory is not bound to the current LPF text. A source-matched advisory is required.");
  }
  const evidence = input.advisory.structuralEvidence;
  if (!evidence?.tokens.length) return fail("partial-macula", "Clause hints are available, but complete structural evidence for course production is missing.");
  const expectedVerses = new Set(input.verses.map(v => `${v.chapter}:${v.verse}`));
  const covered = new Set(evidence.tokens.map(t => t.readerTokenId.split(":").slice(0, 2).join(":")));
  result.coveredVerses = [...covered].filter(ref => expectedVerses.has(ref)).length;
  if ([...covered].some(ref => !expectedVerses.has(ref))) return fail("invalid-macula", "Structural evidence refers to verses outside the published LPF book.");
  if (expectedVerses.size === 0 || result.coveredVerses !== expectedVerses.size) {
    result.issues.push(`Structural evidence covers ${result.coveredVerses} of ${result.totalVerses} published verses. A pilot or excerpt is not a whole-book advisory.`);
  }
  const ids = new Set(evidence.tokens.map(t => t.canonicalSourceTokenId));
  if (ids.size !== evidence.tokens.length) return fail("invalid-macula", "Structural evidence repeats canonical source tokens.");
  if (input.alignedCanonicalTokenIds.some(id => !ids.has(id))) {
    result.issues.push("Structural evidence omits canonical source tokens used by the published alignment.");
  }
  if (!Number.isSafeInteger(input.expectedCanonicalTokens) || (input.expectedCanonicalTokens ?? 0) <= 0) {
    result.issues.push("The published canonical token inventory is unavailable; whole-book completeness cannot yet be verified.");
  } else if (evidence.tokens.length !== input.expectedCanonicalTokens) {
    result.issues.push(`Structural evidence accounts for ${evidence.tokens.length} of ${input.expectedCanonicalTokens} canonical source tokens.`);
  }
  if (result.issues.length) { result.status = "partial-macula"; return result; }
  result.status = "ready";
  result.canDraftBook = true;
  return result;
}
