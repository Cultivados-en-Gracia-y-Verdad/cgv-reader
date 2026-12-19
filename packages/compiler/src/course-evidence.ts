import { coursePlain, type Anchor, type CourseSource, type SourceWitness } from "./course-document.ts";

export interface PublishedTargetUnit {
  unitId: string; surface: string; charStart: number; charEnd: number; canonicalSourceTokenIds: string[];
}
const targetIndexes = new WeakMap<CourseSource, { verses: Map<string, CourseSource["verses"][number]>; words: Map<string, CourseSource["words"]> }>();
const tokenIndexes = new WeakMap<SourceWitness[], Map<string, SourceWitness[]>>();

/** Consume published offsets exactly. Never repair offsets or choose a same-looking word. */
export function courseAlignmentWitness(source: CourseSource, reference: string, unit: PublishedTargetUnit): SourceWitness {
  let index = targetIndexes.get(source);
  if (!index) {
    const words = new Map<string, CourseSource["words"]>();
    for (const word of source.words) { const rows = words.get(word.reference) ?? []; rows.push(word); words.set(word.reference, rows); }
    index = { verses: new Map(source.verses.map(v => [`${v.chapter}:${v.verse}`, v])), words }; targetIndexes.set(source, index);
  }
  const verse = index.verses.get(reference);
  const raw = verse?.sourceText;
  if (!verse || typeof raw !== "string" || !Number.isSafeInteger(unit.charStart) || !Number.isSafeInteger(unit.charEnd)
    || unit.charStart < 0 || unit.charEnd <= unit.charStart || unit.charEnd > raw.length || typeof unit.surface !== "string"
    || coursePlain(raw.slice(unit.charStart, unit.charEnd)).trim() !== coursePlain(unit.surface).trim()
    || !Array.isArray(unit.canonicalSourceTokenIds) || unit.canonicalSourceTokenIds.some(id => typeof id !== "string")) {
    throw new Error(`Published LPF alignment ${reference}, unit ${unit.unitId}: its exact target span does not match the selected text. Correction belongs to the source publisher.`);
  }
  const start = coursePlain(raw.slice(0, unit.charStart)).length;
  const end = coursePlain(raw.slice(0, unit.charEnd)).length;
  const words = (index.words.get(reference) ?? []).filter(w => w.start < end && w.end > start);
  const anchors: Anchor[] = words.length ? [{ start: words[0].n, end: words[words.length - 1].n, role: "local" }] : [];
  return { id: `alignment:${unit.unitId}`, kind: "alignment-unit", references: [reference], sourceIds: unit.canonicalSourceTokenIds,
    anchors, targets: [{ reference, surface: unit.surface, charStart: unit.charStart, charEnd: unit.charEnd, unitId: unit.unitId }] };
}

export function courseTokenWitness(id: string, canonicalIds: string[], units: SourceWitness[], kind: "source-token" | "macula-node"): SourceWitness {
  let index = tokenIndexes.get(units);
  if (!index) {
    index = new Map();
    for (const unit of units) for (const sourceId of unit.sourceIds) { const rows = index.get(sourceId) ?? []; rows.push(unit); index.set(sourceId, rows); }
    tokenIndexes.set(units, index);
  }
  const matching = [...new Set(canonicalIds.flatMap(sourceId => index!.get(sourceId) ?? []))];
  const unique = <T>(values: T[]) => [...new Map(values.map(value => [JSON.stringify(value), value])).values()];
  return { id, kind, sourceIds: canonicalIds, references: [...new Set(matching.flatMap(u => u.references))],
    anchors: unique(matching.flatMap(u => u.anchors)), targets: unique(matching.flatMap(u => u.targets ?? [])) };
}
