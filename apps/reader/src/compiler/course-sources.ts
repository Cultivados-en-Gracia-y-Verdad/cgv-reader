import { CGV_DATASET_PROVENANCE, type ReaderBookId } from "@cgv/core";
import { assessCourseReadiness, type CourseReadiness, type ReadinessInput } from "../../../../packages/compiler/src/course-readiness";
import { loadReaderBook } from "../reader/reader-data";
import { loadLbfAlignmentRaw, loadMaculaPublication, publishedCourseAssets } from "../observer/book-assets";
import { loadLbfRaw } from "../observer/book-assets";
import { buildCourseSource } from "../../../../packages/compiler/src/course-document";
import { describeMorph, morphGntToRmac } from "../observer/morph-describe";
import type { PublishedNativeMacula } from "../observer/published-macula";
import type { SourceWitness, CourseSource } from "../../../../packages/compiler/src/course-document";
import { courseAlignmentWitness, courseTokenWitness, type PublishedTargetUnit } from "../../../../packages/compiler/src/course-evidence";

function targetWitnesses(source: CourseSource, alignment: { links?: Array<{ reference: string; units: PublishedTargetUnit[] }> }) {
  return (alignment.links ?? []).flatMap(link => {
    const ref = /(\d+:\d+)$/.exec(link.reference ?? "")?.[1];
    if (!ref) throw new Error("A published LPF alignment reference is invalid.");
    return (link.units ?? []).map(unit => courseAlignmentWitness(source, ref, unit));
  });
}

export async function loadCourseReadiness(bookId: ReaderBookId): Promise<CourseReadiness> {
  const presence = publishedCourseAssets(bookId);
  const input: ReadinessInput = {
    bookId, datasetVersion: CGV_DATASET_PROVENANCE.gitCommit, lpfAvailable: presence.lpf,
    alignmentAvailable: presence.alignment, verses: [] as Array<{ chapter: number; verse: number }>,
    expectedCanonicalTokens: null as number | null, alignedCanonicalTokenIds: [] as string[],
    advisory: null
  };
  if (!presence.lpf || !presence.alignment) return assessCourseReadiness(input);
  let errorStage: "alignment" | "macula" = "alignment";
  try {
    const book = await loadReaderBook(bookId, "LBF");
    if (book.version !== "LBF") throw new Error("LPF is required; alternate-version fallback is disabled for course production.");
    input.verses = book.verses;
    const alignment = JSON.parse(loadLbfAlignmentRaw(bookId));
    const count = alignment.readerTokenBridge?.canonicalTokenCount;
    input.expectedCanonicalTokens = Number.isSafeInteger(count) && count > 0 ? count : null;
    const ids = new Set<string>();
    for (const link of alignment.links ?? []) for (const unit of link.units ?? []) {
      for (const id of unit.canonicalSourceTokenIds ?? []) if (typeof id === "string") ids.add(id);
    }
    input.alignedCanonicalTokenIds = [...ids];
    errorStage = "macula";
    const publication = await loadMaculaPublication(bookId);
    if (publication?.kind === "native-sblgnt") input.nativePublication = {
      lexicalReview: publication.lexicalReview, references: publication.lpfReferences ?? publication.references, tokenCount: publication.tokens.length, linkedNativeTokens: publication.tokens.filter(t => t.linked).length,
      unmappedCanonicalTokens: publication.unmappedCanonicalTokens, warnings: publication.warnings
    };
    else input.advisory = publication?.advisory ?? null;
    errorStage = "alignment";
    if (input.advisory?.structuralEvidence || input.nativePublication) targetWitnesses(buildCourseSource({ bookId, title: book.title,
      datasetVersion: input.datasetVersion, fingerprint: "preflight", verses: book.verses }), alignment);
    return assessCourseReadiness(input);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return assessCourseReadiness({ ...input, error: message, errorStage,
      unsupportedSchema: /unsupported (?:MACULA|schema|source authority|structural field)/i.test(message) });
  }
}

export async function loadCourseInputs(bookId: ReaderBookId) {
  const readiness = await loadCourseReadiness(bookId);
  if (!readiness.canDraftBook) throw new Error(readiness.issues.join("\n"));
  const book = await loadReaderBook(bookId, "LBF");
  if (book.version !== "LBF") throw new Error("LPF is required for course production.");
  const alignmentRaw = loadLbfAlignmentRaw(bookId);
  const publication = await loadMaculaPublication(bookId);
  if (!publication) throw new Error("Whole-book structural evidence is unavailable.");
  const advisory = publication.kind === "clause-advisory" ? publication.advisory : publication.publication;
  const bytes = new TextEncoder().encode(JSON.stringify({ bookId, dataset: readiness.datasetVersion,
    text: loadLbfRaw(bookId), alignment: alignmentRaw, advisory }));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const fingerprint = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  const alignment = JSON.parse(alignmentRaw);
  if (publication.kind === "native-sblgnt") return nativeCourseInputs(book, publication, alignment, readiness, fingerprint);
  if (!publication.advisory.structuralEvidence) throw new Error("Whole-book structural evidence is unavailable.");
  const structural = publication.advisory.structuralEvidence;
  const source = buildCourseSource({ bookId, title: book.title, datasetVersion: readiness.datasetVersion,
    fingerprint, verses: book.verses, morphology: structural.tokens.map(token => ({
      tokenId: token.tokenId, surface: token.surface, code: token.morphology, description: describeMorph(token.morphology)
    })) });
  const targets = targetWitnesses(source, alignment);
  const witnesses: SourceWitness[] = structural.tokens.map(token =>
    courseTokenWitness(`word:${token.tokenId}`, [token.canonicalSourceTokenId], targets, "source-token"));
  const tokenById = new Map(structural.tokens.map(token => [token.tokenId, token]));
  const walk = (node: (typeof structural.sentences)[number]["roots"][number]): string[] => {
    if (node.kind === "word") return [node.trTokenId];
    const ids = node.children.flatMap(walk);
    witnesses.push(courseTokenWitness(`macula:${node.candidateNodeId}`, ids.map(id => tokenById.get(id)!.canonicalSourceTokenId), targets, "macula-node"));
    return ids;
  };
  for (const sentence of structural.sentences) for (const node of sentence.roots) walk(node);
  source.witnesses!.push(...witnesses, ...targets);
  if (new Set(source.witnesses!.map(w => w.id)).size !== source.witnesses!.length) throw new Error("Published source witnesses repeat stable IDs; course production is held.");
  return { source, alignment, advisory, sourceReadiness: readiness, advisoryManifest: null };
}

function nativeCourseInputs(book: Awaited<ReturnType<typeof loadReaderBook>>, publication: PublishedNativeMacula,
  alignment: any, readiness: CourseReadiness, fingerprint: string) {
  const withheld = new Set(publication.withheldMorphology);
  const source = buildCourseSource({ bookId: book.id, title: book.title, datasetVersion: readiness.datasetVersion,
    fingerprint, verses: book.verses, originalTextBasis: "LPF/TR1894 text and alignment; native MACULA SBLGNT is a separately identified second witness.",
    dataLimitations: [...publication.warnings], morphology: publication.tokens.filter(t => !withheld.has(t.id)).map(token => {
      const code = morphGntToRmac(token.morphology, token.lemma);
      return { tokenId: token.readerTokenId, surface: token.surface, code,
        description: `SBLGNT · ${describeMorph(code)}. The published LPF Reader-token bridge controls applicability.` };
    }) });
  const units = new Map<string, any>();
  for (const link of alignment.links) for (const unit of link.units) units.set(unit.unitId, unit);
  const targets: SourceWitness[] = targetWitnesses(source, alignment).map(target => ({ ...target,
    canonicalSourceIds: target.sourceIds, sourceIds: units.get(target.id.slice("alignment:".length)).sourceTokenIds,
    basis: "SBLGNT", usable: units.get(target.id.slice("alignment:".length)).sourceTokenIds.length > 0
      && units.get(target.id.slice("alignment:".length)).sourceTokenIds.length === target.sourceIds.length }));
  const safeTargets = targets.filter(t => t.usable);
  const sourceOnly = targets.filter(t => !t.usable);
  const tokens = new Map(publication.tokens.map(token => [token.id, token]));
  const witnesses: SourceWitness[] = publication.tokens.map(token => {
    const witness = courseTokenWitness(`word:${token.readerTokenId}`, [token.readerTokenId], safeTargets, "source-token");
    if (withheld.has(token.id)) return { ...witness, basis: "SBLGNT", usable: false,
      limitation: "Published lexical verification excludes a feature of this morphology code." };
    return { ...witness, basis: "SBLGNT", usable: witness.anchors.length > 0,
      limitation: witness.anchors.length ? "Native SBLGNT morphology linked through a published LPF alignment unit; no new TR correspondence is asserted."
        : "This native SBLGNT token has no unambiguous published LPF target. A missing or mixed Reader/TR unit cannot establish its LPF grammar." };
  });
  const usableWords = new Set(witnesses.filter(w => w.usable).map(w => w.sourceIds[0]));
  let heldGroups = 0;
  for (const group of publication.groups) {
    const witness = courseTokenWitness(`macula:${group.id}`, group.terminalIds.map(id => tokens.get(id)!.readerTokenId), safeTargets, "macula-node");
    const spansByVerse = new Map<string, { start: number; end: number }>();
    for (const anchor of witness.anchors) for (const word of source.words.slice(anchor.start - 1, anchor.end)) {
      const span = spansByVerse.get(word.reference) ?? { start: word.n, end: word.n };
      span.start = Math.min(span.start, word.n); span.end = Math.max(span.end, word.n); spansByVerse.set(word.reference, span);
    }
    const crossesSourceOnly = sourceOnly.some(target => target.anchors.some(anchor => source.words.slice(anchor.start - 1, anchor.end).some(word => {
      const span = spansByVerse.get(word.reference); return span && word.n >= span.start && word.n <= span.end;
    })));
    const usable = group.completeReaderBridge && group.terminalIds.every(id => usableWords.has(tokens.get(id)!.readerTokenId)) && !crossesSourceOnly;
    if (!usable) heldGroups++;
    witnesses.push({ ...witness, basis: "SBLGNT", usable, limitation: usable
      ? "Unreviewed native SBLGNT structure, offered as a second witness only. The independent reading must test the LPF relationship."
      : "A terminal is excluded or the published TR/LPF connection is incomplete. This group cannot establish an LPF/TR grammatical relationship." });
  }
  source.dataLimitations!.push(`${heldGroups} native groups are withheld as LPF grammatical witnesses because a terminal is excluded or the published connection is incomplete.`);
  const mixed = targets.filter(t => t.sourceIds.length && !t.usable);
  if (mixed.length) source.dataLimitations!.push(`${mixed.length} published LPF units mix different Reader/TR token counts (${mixed.flatMap(t => t.references).join(", ")}). These units are withheld; no individual correspondence is guessed.`);
  const affected = [...new Set(publication.tokens.filter(t => !t.linked).map(t => t.reference))];
  source.dataLimitations!.push(`Unlinked native-token references: ${affected.join(", ")}. Do not fill these links from spelling, ordinal positions or model memory.`);
  const canonicalIds = new Set<string>();
  for (const unit of units.values()) for (const id of unit.canonicalSourceTokenIds) canonicalIds.add(id);
  const unrepresented = publication.canonicalTokenCount - canonicalIds.size;
  if (unrepresented > 0) source.dataLimitations!.push(`${unrepresented} canonical TR tokens are counted in the published inventory but have no source ID represented in LPF alignment units. Their identities or positions are not inferred by this consumer.`);
  source.witnesses!.push(...witnesses, ...targets);
  if (new Set(source.witnesses!.map(w => w.id)).size !== source.witnesses!.length) throw new Error("Published source witnesses repeat stable IDs.");
  return { source, alignment, advisory: publication.publication, advisoryManifest: publication.manifest, sourceReadiness: readiness };
}
