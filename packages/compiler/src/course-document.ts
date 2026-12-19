/** Application-owned course draft format. Manager approval remains external. */
export interface SourceWord { n: number; reference: string; start: number; end: number }
export interface SourceVerse { chapter: number; verse: number; text: string; sourceText?: string }
export interface Anchor { start: number; end: number; role?: "local" | "context" }
export interface SourceWitness {
  id: string; kind: "lpf-text" | "source-token" | "macula-node" | "alignment-unit";
  references: string[]; sourceIds: string[]; anchors: Anchor[];
  targets?: Array<{ reference: string; surface: string; charStart: number; charEnd: number; unitId?: string }>;
  basis?: "LPF" | "TR1894" | "SBLGNT";
  canonicalSourceIds?: string[];
  usable?: boolean;
  limitation?: string;
}
/** Application observation dispositions; these are not Manager gate or finding states. */
export const observationDispositions = ["observed", "checked-absent", "inapplicable", "unresolved", "evidence-unavailable", "not-examined"] as const;
export type ObservationDisposition = typeof observationDispositions[number];
export interface CourseSource {
  bookId: string; title: string; bibleVersion: "LPF"; datasetVersion: string; fingerprint: string;
  verses: SourceVerse[]; words: SourceWord[];
  morphology?: Array<{ tokenId: string; surface: string; code: string; description: string }>;
  witnesses?: SourceWitness[];
  dataLimitations?: string[];
  originalTextBasis?: string;
}
export interface CourseBoundary {
  id: string; start: number; end: number; rationale: string;
  evidence: Anchor[]; continuity: string; alternatives: string[];
  plan?: UnitPlan;
}
export interface CourseArchitecture {
  units: CourseBoundary[];
  sections: Array<{ id: string; unitIds: string[]; rationale: string; evidence: Anchor[] }>;
}
export interface CourseSlide {
  text: string; kind: "explicit" | "inference" | "undetermined";
  evidence: Anchor[]; reasoning: string; limitation: string;
  morphologyIds?: string[];
  witnessIds?: string[];
}
export interface CourseMovement {
  id: string; start: number; end: number; depth: number; slides: CourseSlide[];
}
export interface CourseUnit {
  unitId: string; summary: string;
  observations: Array<{ domain: number; disposition: ObservationDisposition; finding: string; evidence: Anchor[];
    witnessIds: string[]; examined: Anchor[]; method: string; limitation: string }>;
  connections: Array<{ from: Anchor; to: Anchor; relation: string; evidence: Anchor[]; limitation: string; witnessIds: string[]; basis: string; alternatives: string[] }>;
  movements: CourseMovement[];
}
export interface UnitPlan {
  unitId: string; summary: string; observations: CourseUnit["observations"]; connections: CourseUnit["connections"];
  phrases: Array<{ id: string; start: number; end: number; depth: number; contribution: string; evidence: Anchor[]; witnessIds: string[] }>;
}
export interface WriterProse { unitId: string; explanations: Array<{ movementId: string; slides: CourseSlide[] }> }
export function assembleCourseUnit(plan: UnitPlan, prose: WriterProse): CourseUnit {
  if (plan.unitId !== prose.unitId || JSON.stringify(prose.explanations.map(p => p.movementId)) !== JSON.stringify(plan.phrases.map(p => p.id))) throw new Error("Escriba changed the frozen phrase structure.");
  return { unitId: plan.unitId, summary: plan.summary, observations: plan.observations, connections: plan.connections,
    movements: plan.phrases.map((phrase, i) => ({ id: phrase.id, start: phrase.start, end: phrase.end, depth: phrase.depth, slides: prose.explanations[i].slides })) };
}
export function unitPlanProblems(plan: UnitPlan, bounds: { id: string; start: number; end: number }, source: CourseSource,
  options: { allowVerseCrossing?: boolean; allowUnfinished?: boolean } = {}): string[] {
  const problems: string[] = [];
  const anchors = (items: Anchor[]) => Array.isArray(items) && items.every(a => validAnchor(a, source)
    && (a.role === "context" || (a.start >= bounds.start && a.end <= bounds.end)));
  if (plan.unitId !== bounds.id || !plan.summary?.trim() || !plan.phrases.length) return ["The phrase plan does not match its unit or lacks its proposed H2 summary."];
  let next = bounds.start;
  const ids = new Set<string>();
  for (const phrase of plan.phrases) {
    if (ids.has(phrase.id) || !phrase.id || phrase.start !== next || phrase.end < phrase.start || phrase.end > bounds.end
      || !Number.isInteger(phrase.depth) || phrase.depth < 0 || phrase.depth > 8
      || !phrase.contribution.trim() || !phrase.evidence.length || !anchors(phrase.evidence)
      || !phrase.witnessIds.length || !courseWitnessesSupport(phrase.witnessIds, phrase.evidence, source, phrase)) problems.push("The phrase plan has incomplete source coverage or untraceable structure.");
    if (!options.allowVerseCrossing && validAnchor(phrase, source) && sourcePieces(source, phrase).length > 1) problems.push("A teaching phrase cannot cross a verse boundary; retain the connection in its evidence instead.");
    ids.add(phrase.id); next = phrase.end + 1;
  }
  if (next !== bounds.end + 1) problems.push("The phrase plan omits source words.");
  problems.push(...observationProblems(plan.observations, bounds, source, options.allowUnfinished));
  if (plan.connections.some(c => !anchors([c.from, c.to, ...c.evidence]) || !c.witnessIds.length
    || !courseWitnessesSupport(c.witnessIds, [c.from, c.to, ...c.evidence], source))) problems.push("A grammatical connection is not source-bound.");
  return problems;
}
export interface CourseDraft {
  schema: "cgv.course-draft"; schemaVersion: 1; bookId: string; sourceFingerprint: string;
  sectionTitles: Array<{ id: string; title: string }>;
  units: CourseUnit[];
}
export interface CourseReview {
  suitableDraft: boolean;
  findings: Array<{ reference: string; quote: string; quoteFrom: "lpf" | "proposal"; issue: string; blocksDraft: boolean; evidence: Anchor[] }>;
  uncertainties: string[];
  checkedScope: string;
  evidenceChecks: Anchor[];
}
export interface CoursePackage {
  schema: "cgv.course-package"; schemaVersion: 1; source: CourseSource; architecture: CourseArchitecture;
  draft: CourseDraft; review: CourseReview;
  verification: { mechanicalProblems: string[]; layoutReviewed: false; releaseStatus: "NOT_RELEASED";
    methodSha256: string; reviewedDraftSha256: string; authorRun: string; reviewerRun: string;
    workflowSha256?: string; models?: { architecture: string; writer: string; reviewer: string } };
  billing?: { execution?: string; note?: string; knownUsd: number; reservedMaximumUsd: number; ceilingUsd: number; calls: Array<{ stage: string; run: string; maximumUsd: number; status: string; usage: Record<string, unknown> | null }> };
  resumption?: { executionReceipts: Array<{ run: string; agentId: string; stage: string; model: string; reasoning: string; inputSha256: string; responseSha256: string; artifactSha256: string; reviewedDraftSha256?: string; authority: string }>;
    base: { source: CourseSource; architecture: CourseArchitecture; draft: CourseDraft };
    tasks: Array<{ run: string; agentId: string; stage: string; model: string; reasoning: string; authority: string; input: Record<string, string>; output: unknown }>;
    findings: unknown; sourceEquivalence?: unknown; correctionDispositions?: unknown };
  evidence?: { advisory: unknown; alignment: unknown; observerInput: unknown; advisoryManifest?: unknown; sourceReadiness?: unknown };
}

export function coursePlain(text: string) { return text.replace(/\*/g, "").normalize("NFC"); }
export function buildCourseSource(input: Omit<CourseSource, "words" | "bibleVersion">): CourseSource {
  let n = 0;
  const verses = input.verses.map(v => ({ ...v, sourceText: v.sourceText ?? v.text, text: coursePlain(v.text) }));
  const words = verses.flatMap(v => [...v.text.matchAll(/\S+/gu)].map(match => ({
    n: ++n, reference: `${v.chapter}:${v.verse}`, start: match.index!, end: match.index! + match[0].length
  })));
  const lpfWitnesses: SourceWitness[] = words.map(word => ({ id: `lpf:${word.n}`, kind: "lpf-text", references: [word.reference],
    sourceIds: [], anchors: [{ start: word.n, end: word.n, role: "local" }] }));
  return { ...input, bibleVersion: "LPF", verses, words, witnesses: [...lpfWitnesses, ...(input.witnesses ?? [])] };
}

function validAnchor(anchor: Anchor, source: CourseSource) {
  return anchor && Number.isSafeInteger(anchor.start) && Number.isSafeInteger(anchor.end)
    && anchor.start >= 1 && anchor.end >= anchor.start && anchor.end <= source.words.length;
}
const overlaps = (a: Anchor, b: Anchor) => a.start <= b.end && a.end >= b.start;
const witnessIndexes = new WeakMap<CourseSource, Map<string, SourceWitness>>();
export function courseWitnessesSupport(ids: string[] | undefined, evidence: Anchor[], source: CourseSource, local?: Anchor): boolean {
  if (!Array.isArray(ids) || !Array.isArray(evidence)) return false;
  let index = witnessIndexes.get(source);
  if (!index) { index = new Map((source.witnesses ?? []).map(w => [w.id, w])); witnessIndexes.set(source, index); }
  const witnesses = ids.map(id => index!.get(id));
  if (witnesses.some(w => !w || w.usable === false || !w.anchors?.some(a => validAnchor(a, source) && evidence.some(e => validAnchor(e, source) && overlaps(a, e))))) return false;
  return !local || witnesses.some(w => w!.anchors.some(a => overlaps(a, local) && evidence.some(e => e.role !== "context" && overlaps(a, e) && overlaps(e, local))));
}
function covers(anchors: Anchor[], bounds: Anchor): boolean {
  let next = bounds.start;
  for (const a of [...anchors].sort((a,b) => a.start - b.start)) {
    if (a.start > next) return false;
    next = Math.max(next, a.end + 1);
  }
  return next > bounds.end;
}
function observationProblems(observations: CourseUnit["observations"], bounds: Anchor, source: CourseSource, allowUnfinished = false): string[] {
  if (!Array.isArray(observations) || observations.length !== 21 || new Set(observations.map(o => o.domain)).size !== 21) return ["All 21 observation domains require an evidenced disposition."];
  const errors: string[] = [];
  for (const o of observations) {
    const valid = (items: Anchor[]) => Array.isArray(items) && items.every(a => validAnchor(a, source)
      && (a.role === "context" || (a.start >= bounds.start && a.end <= bounds.end)));
    if (!Number.isInteger(o.domain) || o.domain < 1 || o.domain > 21 || !observationDispositions.includes(o.disposition)
      || !o.finding?.trim() || !o.method?.trim() || typeof o.limitation !== "string" || !valid(o.evidence) || !valid(o.examined)
      || !courseWitnessesSupport(o.witnessIds, o.evidence, source)) { errors.push(`Observation ${o.domain}: invalid disposition, scope or witness.`); continue; }
    if (o.disposition !== "not-examined" && !covers(o.examined.filter(a => a.role !== "context"), bounds)) errors.push(`Observation ${o.domain}: the examined scope does not cover the unit.`);
    if (["observed", "unresolved"].includes(o.disposition) && (!o.evidence.length || !o.witnessIds.length)) errors.push(`Observation ${o.domain}: the finding needs exact evidence.`);
    if (["inapplicable", "unresolved", "evidence-unavailable", "not-examined"].includes(o.disposition) && !o.limitation.trim()) errors.push(`Observation ${o.domain}: explain the limitation or reason.`);
    if (!allowUnfinished && ["evidence-unavailable", "not-examined"].includes(o.disposition)) errors.push(`Observation ${o.domain}: required observation work remains unfinished.`);
  }
  return errors;
}
export function sourcePieces(source: CourseSource, anchor: Anchor) {
  if (!validAnchor(anchor, source)) throw new Error("Evidence anchor is outside the selected LPF source.");
  const words = source.words.slice(anchor.start - 1, anchor.end);
  const groups: Array<{ reference: string; text: string }> = [];
  for (let i = 0; i < words.length;) {
    let end = i;
    while (end + 1 < words.length && words[end + 1].reference === words[i].reference) end++;
    const reference = words[i].reference;
    const verse = source.verses.find(v => `${v.chapter}:${v.verse}` === reference)!;
    groups.push({ reference, text: verse.text.slice(words[i].start, words[end].end) });
    i = end + 1;
  }
  return groups;
}

export function architectureProblems(architecture: CourseArchitecture, source: CourseSource): string[] {
  const problems: string[] = [];
  if (!architecture || !Array.isArray(architecture.units) || !architecture.units.length || !Array.isArray(architecture.sections)) return ["A complete H1/H2 proposal is required."];
  let next = 1;
  const ids = new Set<string>();
  for (const unit of architecture.units) {
    if (!unit.id || ids.has(unit.id)) problems.push("Unit identifiers must be unique.");
    ids.add(unit.id);
    if (!validAnchor(unit, source) || unit.start !== next) problems.push(`H2 ${unit.id}: source coverage has a gap, overlap or reordered text.`);
    next = unit.end + 1;
    if (!unit.rationale?.trim() || !unit.continuity?.trim() || !Array.isArray(unit.alternatives)
      || !unit.evidence?.length || unit.evidence.some(a => !validAnchor(a, source))) problems.push(`H2 ${unit.id}: boundary evidence or continuity assessment is missing.`);
  }
  if (next !== source.words.length + 1) problems.push("H2 units do not account for the complete LPF book.");
  const flattened = architecture.sections.flatMap(s => s.unitIds);
  if (JSON.stringify(flattened) !== JSON.stringify(architecture.units.map(u => u.id))) problems.push("H1 groups must account for consecutive H2 units exactly once.");
  const sectionIds = new Set<string>();
  for (const section of architecture.sections) {
    if (!section.id || sectionIds.has(section.id) || !section.unitIds.length || !section.rationale?.trim()
      || !section.evidence?.length || section.evidence.some(a => !validAnchor(a, source))) problems.push("H1 grouping lacks unique identity or textual evidence.");
    sectionIds.add(section.id);
  }
  return problems;
}

export function courseDraftProblems(draft: CourseDraft, architecture: CourseArchitecture, source: CourseSource): string[] {
  if (source.bibleVersion !== "LPF") return ["Published LPF is required for a CGV course; another version cannot substitute."];
  const problems = architectureProblems(architecture, source);
  if (problems.length) return problems;
  if (!draft || draft.schema !== "cgv.course-draft" || draft.schemaVersion !== 1
    || draft.bookId !== source.bookId || draft.sourceFingerprint !== source.fingerprint) return [...problems, "Draft does not match the immutable LPF source."];
  if (!Array.isArray(draft.units) || JSON.stringify(draft.units.map(u => u.unitId)) !== JSON.stringify(architecture.units.map(u => u.id))) return [...problems, "Draft units do not match the reviewed architecture."];
  if (!Array.isArray(draft.sectionTitles) || JSON.stringify(draft.sectionTitles.map(s => s.id)) !== JSON.stringify(architecture.sections.map(s => s.id))) problems.push("H1 titles do not match the source-supported groups.");
  const evidenceValid = (anchors: Anchor[], local: Anchor) => Array.isArray(anchors) && anchors.every(a => validAnchor(a, source)
    && (a.role === "context" || (a.start >= local.start && a.end <= local.end)));
  const quoted = (text: string, label: string, anchors: Anchor[]) => {
    if (typeof text !== "string") { problems.push(`${label}: expected text.`); return; }
    const pieces = anchors.filter(a => validAnchor(a, source)).flatMap(a => sourcePieces(source, a));
    for (const match of text.matchAll(/«([^»]+)»/g)) if (!pieces.some(v => v.text.includes(coursePlain(match[1])))) problems.push(`${label}: Scripture quotation is absent from its declared LPF evidence span.`);
    if (/(^|\n)\s*#{1,6}\s/.test(text) || /https?:\/\//i.test(text)) problems.push(`${label}: new teaching headings or external links cannot enter the source-driven explanation.`);
  };
  for (const [index, section] of (draft.sectionTitles ?? []).entries()) {
    if (!section.title?.trim()) problems.push("H1 summary is empty.");
    const units = architecture.sections[index]?.unitIds.map(id => architecture.units.find(u => u.id === id)!).filter(Boolean) ?? [];
    quoted(section.title, section.id, units.length ? [{ start: units[0].start, end: units[units.length - 1].end }] : []);
  }
  for (const [index, unit] of draft.units.entries()) {
    const bounds = architecture.units[index];
    if (bounds.plan) problems.push(...unitPlanProblems(bounds.plan, bounds, source));
    if (!bounds.plan || bounds.plan.unitId !== unit.unitId
      || bounds.plan.summary !== unit.summary
      || JSON.stringify(unit.observations) !== JSON.stringify(bounds.plan.observations)
      || JSON.stringify(unit.connections) !== JSON.stringify(bounds.plan.connections)) problems.push(`${unit.unitId}: the compiled observation/architecture handoff is missing or changed.`);
    quoted(unit.summary, unit.unitId, [bounds, ...bounds.evidence]);
    if (!unit.summary?.trim()) problems.push(`${unit.unitId}: H2 summary is missing.`);
    problems.push(...observationProblems(unit.observations, bounds, source));
    for (const observation of unit.observations ?? []) quoted(observation.finding, unit.unitId, observation.evidence ?? []);
    if (!Array.isArray(unit.connections) || unit.connections.some(c => !evidenceValid([c.from, c.to], bounds)
      || !c.relation?.trim() || !c.evidence?.length || !evidenceValid(c.evidence, bounds)
      || !c.witnessIds?.length || !courseWitnessesSupport(c.witnessIds, [c.from, c.to, ...c.evidence], source)
      || !c.basis?.trim() || !Array.isArray(c.alternatives))) problems.push(`${unit.unitId}: grammatical connections are not traceable to their original witnesses.`);
    let next = bounds.start;
    const movementIds = new Set<string>();
    if (!Array.isArray(unit.movements) || !unit.movements.length) { problems.push(`${unit.unitId}: phrase development is missing.`); continue; }
    for (const m of unit.movements) {
      const phrase = bounds.plan?.phrases.find(p => p.id === m.id);
      if (!phrase || m.start !== phrase.start || m.end !== phrase.end || m.depth !== phrase.depth) problems.push(`${m.id}: the writer changed the frozen outline.`);
      if (!m.id || movementIds.has(m.id)) problems.push(`${unit.unitId}: phrase identifiers must be unique.`);
      movementIds.add(m.id);
      if (!validAnchor(m, source) || m.start !== next || m.end > bounds.end) problems.push(`${unit.unitId}: phrases omit, repeat or reorder LPF words.`);
      next = m.end + 1;
      if (!Number.isInteger(m.depth) || m.depth < 0 || m.depth > 8) problems.push(`${m.id}: invalid display indentation.`);
      if (!Array.isArray(m.slides) || !m.slides.length) { problems.push(`${m.id}: fuller explanation is missing.`); continue; }
      for (const slide of m.slides) {
        quoted(slide.text, m.id, [m, ...(slide.evidence ?? [])]);
        if (!slide.text?.trim() || !["explicit", "inference", "undetermined"].includes(slide.kind)
          || !slide.reasoning?.trim() || !slide.evidence?.length || !evidenceValid(slide.evidence, bounds)
          || !slide.evidence.some(a => a.role !== "context" && a.start <= m.end && a.end >= m.start)
          || !slide.witnessIds?.length || !courseWitnessesSupport(slide.witnessIds, slide.evidence, source, m)
          || typeof slide.limitation !== "string") problems.push(`${m.id}: explanatory claim lacks its evidence, reasoning or qualification.`);
        if (slide.morphologyIds && (!Array.isArray(slide.morphologyIds) || slide.morphologyIds.some(id => !source.morphology?.some(token => token.tokenId === id)
          || !slide.witnessIds?.includes(`word:${id}`) || !courseWitnessesSupport([`word:${id}`], slide.evidence, source)))) problems.push(`${m.id}: morphology is not traceable to the claimed LPF phrase through its published alignment.`);
      }
    }
    if (next !== bounds.end + 1) problems.push(`${unit.unitId}: phrase inventory does not cover the complete unit.`);
  }
  return problems;
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const scripture = (s: string) => `*«${s}»*`;
// Existing Escriba emphasis permits only bare underline tags, never attributes or other HTML.
const underline = (s: string) => s.replace(/&lt;(\/?)u&gt;/g, "<$1u>");
const proseMd = (s: string) => underline(s.replace(/</g, "&lt;").replace(/>/g, "&gt;")).replace(/«([^»]+)»/g, (_, q: string) => scripture(q));
const proseHtml = (s: string) => underline(escapeHtml(s)).replace(/«([^»]+)»/g, "<em>«$1»</em>").replace(/\n/g, "<br>");
const refLabel = (source: CourseSource, range: Anchor) => {
  const first = source.words[range.start - 1].reference, last = source.words[range.end - 1].reference;
  return `${source.title} ${first}${first === last ? "" : `–${last}`}`;
};

export function renderCourseMarkdown(pkg: CoursePackage): string {
  assertCourseDraftExportable(pkg);
  const problems = courseDraftProblems(pkg.draft, pkg.architecture, pkg.source);
  if (problems.length) throw new Error(problems.join("\n"));
  const { source, architecture, draft } = pkg;
  const lines = ["<!-- CGV draft · NOT_RELEASED · source LPF · independent review and Manager gates remain required -->", ""];
  for (const section of architecture.sections) {
    const units = section.unitIds.map(id => architecture.units.find(u => u.id === id)!);
    lines.push(`# ${refLabel(source, { start: units[0].start, end: units[units.length - 1].end })} — ${proseMd(draft.sectionTitles.find(s => s.id === section.id)!.title).replace(/\n/g, " ")}`, "");
    for (const boundary of units) {
      const unit = draft.units.find(u => u.unitId === boundary.id)!;
      lines.push(`## ${refLabel(source, boundary)} — ${proseMd(unit.summary).replace(/\n/g, " ")}`, "");
      let reference = "";
      for (const movement of unit.movements) {
        for (const [pieceIndex, piece] of sourcePieces(source, movement).entries()) {
          if (piece.reference !== reference) {
            reference = piece.reference;
            const verse = source.verses.find(v => `${v.chapter}:${v.verse}` === reference)!;
            lines.push(`#### ${source.title} ${reference}`, "", scripture(verse.text), "");
          }
          const indent = "    ".repeat(movement.depth);
          lines.push(`${indent}- **${scripture(piece.text)}**`, "");
          if (pieceIndex === 0) for (const [i, slide] of movement.slides.entries()) {
            if (i) lines.push(`${indent}    ---`, "", `${indent}    ${scripture(piece.text)}`, "");
            for (const line of proseMd(slide.text).split("\n")) lines.push(`${indent}    ${line}`);
            if (slide.morphologyIds?.length) lines.push(`${indent}    ${slide.morphologyIds.map(id => {
              const token = source.morphology!.find(t => t.tokenId === id)!;
              return `${token.surface} [${token.code}][^m-${id.replace(/[^a-zA-Z0-9-]/g, "-")}]`;
            }).join(" · ")}`);
            lines.push("");
          }
        }
      }
    }
  }
  const morphIds = new Set(draft.units.flatMap(u => u.movements.flatMap(m => m.slides.flatMap(s => s.morphologyIds ?? []))));
  if (morphIds.size) lines.push("# Apéndices", "");
  for (const id of morphIds) {
    const token = source.morphology!.find(t => t.tokenId === id)!;
    lines.push(`[^m-${id.replace(/[^a-zA-Z0-9-]/g, "-")}]: ${token.surface} · ${token.code} · ${token.description}`, "");
  }
  return lines.join("\n");
}

export function renderCourseHtml(pkg: CoursePackage, presentation = false, reviewPreview = false): string {
  if (!reviewPreview) assertCourseDraftExportable(pkg);
  const problems = courseDraftProblems(pkg.draft, pkg.architecture, pkg.source);
  if (problems.length) throw new Error(problems.join("\n"));
  const { source, architecture, draft } = pkg;
  const quote = (text: string) => `<em>«${escapeHtml(text)}»</em>`;
  const html: string[] = [];
  for (const section of architecture.sections) {
    const units = section.unitIds.map(id => architecture.units.find(u => u.id === id)!);
    html.push(`<section class="slide heading"><h1>${escapeHtml(refLabel(source, { start: units[0].start, end: units[units.length - 1].end }))} — ${proseHtml(draft.sectionTitles.find(s => s.id === section.id)!.title)}</h1></section>`);
    for (const boundary of units) {
      const unit = draft.units.find(u => u.unitId === boundary.id)!;
      html.push(`<section class="slide heading"><h2>${escapeHtml(refLabel(source, boundary))} — ${proseHtml(unit.summary)}</h2></section>`);
      let reference = "";
      for (const movement of unit.movements) for (const [pieceIndex, piece] of sourcePieces(source, movement).entries()) {
        if (piece.reference !== reference) {
          reference = piece.reference;
          const verse = source.verses.find(v => `${v.chapter}:${v.verse}` === reference)!;
          html.push(`<section class="slide verse"><h4>${escapeHtml(source.title)} ${reference}</h4><blockquote>${quote(verse.text)}</blockquote></section>`);
        }
        const slides = pieceIndex === 0 ? movement.slides : [];
        if (!slides.length) html.push(`<section class="slide"><p class="anchor">${quote(piece.text)}</p></section>`);
        for (const slide of slides) {
          const morphology = (slide.morphologyIds ?? []).map(id => {
            const token = source.morphology!.find(t => t.tokenId === id)!;
            const label = `${escapeHtml(token.surface)} · ${escapeHtml(token.code)}`;
            return `<details class="morph"><summary>${label}</summary><p>${escapeHtml(token.description)}</p></details><p class="morph-print">${label} · ${escapeHtml(token.description)}</p>`;
          }).join("");
          html.push(`<section class="slide" style="--depth:${movement.depth}"><small>${escapeHtml(source.title)} ${piece.reference}</small><p class="anchor"><strong>${quote(piece.text)}</strong></p><div class="comment">${proseHtml(slide.text)}${morphology}</div></section>`);
        }
      }
    }
  }
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="cgv-source-fingerprint" content="${escapeHtml(source.fingerprint)}"><title>${escapeHtml(source.title)} — CGV</title><style>
:root{font:24px/1.55 Georgia,serif;color:#252822;background:#f7f4ed}body{margin:0}main{max-width:1100px;margin:auto;padding:2rem}.draft{font:600 .8rem system-ui;color:#765416}.slide{padding:1.25rem 0;border-bottom:1px solid #d5cbb9}.anchor{font-size:1.15rem;color:#234950;margin-left:calc(var(--depth,0)*1rem)}.comment{margin-left:calc((var(--depth,0) + 1)*1rem)}blockquote{margin-left:0}h1,h2,h4{line-height:1.3}small{font:.75rem system-ui;color:#696d64}.morph{font:18px/1.5 system-ui;margin-top:1rem}.morph summary{cursor:pointer}.morph-print{display:none}
${presentation ? "html{scroll-snap-type:y proximity}.slide{min-height:85vh;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;scroll-snap-align:start;font-size:clamp(26px,3.2vw,44px);padding:2rem 0}.slide small{font-size:18px}main{max-width:1400px}h1,h2{font-size:1.25em}" : ""}
@media(max-width:650px){:root{font-size:21px}main{padding:1rem}.anchor{margin-left:min(calc(var(--depth,0)*.5rem),2rem)}.comment{margin-left:calc(min(calc(var(--depth,0)*.5rem),2rem) + .75rem)}}@media print{.slide{break-inside:avoid;min-height:0}body{background:white}.morph{display:none}.morph-print{display:block;font:12pt/1.5 system-ui}${presentation ? ".slide{break-after:page;font-size:24pt}" : ""}}
</style></head><body><main><p class="draft">CGV · Propuesta · NOT_RELEASED · LPF · ${pkg.review.suitableDraft && !pkg.review.findings.some(f => f.blocksDraft) ? "Aprobaciones del Manager y revisión visual pendientes" : "REQUIERE CORRECCIONES · Exportación del manual bloqueada"}</p>${html.join("\n")}</main></body></html>`;
}

export function assertCourseDraftExportable(pkg: CoursePackage) {
  if (courseReviewProblems(pkg.review, pkg.source, pkg.draft).length || !pkg.review.suitableDraft || pkg.review.findings.some(f => f.blocksDraft) || pkg.verification.mechanicalProblems.length
    || !pkg.verification.authorRun || !pkg.verification.reviewerRun || pkg.verification.authorRun.split(",").includes(pkg.verification.reviewerRun)
    || pkg.verification.releaseStatus !== "NOT_RELEASED") throw new Error("The course proposal still has blocking findings or lacks independent review.");
}

/** Schemas constrain agent output; they do not establish the reading's correctness. */
const string = { type: "string" };
const integer = { type: "integer" };
const array = (items: unknown) => ({ type: "array", items });
const object = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, properties, required: Object.keys(properties) });
const anchorSchema = object({ start: integer, end: integer, role: { type: "string", enum: ["local", "context"] } });
export const architectureSchema = object({
  units: array(object({ id: string, start: integer, end: integer, rationale: string, evidence: array(anchorSchema), continuity: string, alternatives: array(string) })),
  sections: array(object({ id: string, unitIds: array(string), rationale: string, evidence: array(anchorSchema) }))
});
export const unitSchema = object({
  unitId: string, summary: string,
  observations: array(object({ domain: integer, disposition: { type: "string", enum: observationDispositions }, finding: string, evidence: array(anchorSchema), witnessIds: array(string),
    examined: array(anchorSchema), method: string, limitation: string })),
  connections: array(object({ from: anchorSchema, to: anchorSchema, relation: string, evidence: array(anchorSchema), limitation: string, witnessIds: array(string), basis: string, alternatives: array(string) })),
  movements: array(object({ id: string, start: integer, end: integer, depth: integer,
    slides: array(object({ text: string, kind: { type: "string", enum: ["explicit", "inference", "undetermined"] }, evidence: array(anchorSchema), reasoning: string, limitation: string, morphologyIds: array(string), witnessIds: array(string) })) }))
});
export const titlesSchema = object({ titles: array(object({ id: string, title: string })) });
export const reviewSchema = object({ suitableDraft: { type: "boolean" }, findings: array(object({ reference: string, quote: string, quoteFrom: { type: "string", enum: ["lpf", "proposal"] },
  issue: string, blocksDraft: { type: "boolean" }, evidence: array(anchorSchema) })), uncertainties: array(string), checkedScope: string, evidenceChecks: array(anchorSchema) });

export const readingSchema = object({ observations: unitSchema.properties.observations, connections: unitSchema.properties.connections,
  development: array(object({ start: integer, end: integer, contribution: string, evidence: array(anchorSchema), witnessIds: array(string) })) });
export const unitPlanSchema = object({ unitId: string, observations: unitSchema.properties.observations, connections: unitSchema.properties.connections,
  summary: string, phrases: array(object({ id: string, start: integer, end: integer, depth: integer, contribution: string, evidence: array(anchorSchema), witnessIds: array(string) })) });
const slideSchema = object({ text: string, kind: { type: "string", enum: ["explicit", "inference", "undetermined"] }, evidence: array(anchorSchema), reasoning: string, limitation: string, morphologyIds: array(string), witnessIds: array(string) });
export const writerSchema = object({ unitId: string, explanations: array(object({ movementId: string, slides: array(slideSchema) })) });

export function courseReviewProblems(review: CourseReview, source: CourseSource, inspected?: unknown): string[] {
  const problems: string[] = [];
  if (!review.checkedScope?.trim() || !review.evidenceChecks?.length || review.evidenceChecks.some(a => !validAnchor(a, source))) problems.push("Independent reading must identify the checked scope and textual evidence.");
  else if (!covers(review.evidenceChecks, { start: 1, end: source.words.length })) problems.push("Independent reading must account for the complete reviewed source, not one sample verse.");
  if (review.suitableDraft && review.findings.some(f => f.blocksDraft)) problems.push("Independent reading contradicts its blocking findings.");
  if (!review.suitableDraft && !review.findings.length && !review.uncertainties.length) problems.push("An unsuitable draft requires findings or an identified unresolved decision.");
  const strings = (value: unknown): string[] => typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(strings)
    : value && typeof value === "object" ? Object.values(value).flatMap(strings) : [];
  const proposalStrings = inspected ? strings(inspected) : [];
  for (const finding of review.findings) {
    if (!finding.reference?.trim() || !finding.quote?.trim() || !finding.issue?.trim() || !finding.evidence?.length
      || finding.evidence.some(a => !validAnchor(a, source))) { problems.push("Every review finding requires exact evidence, reference, quotation and explanation."); continue; }
    // A single contiguous anchor may span verses. Never join separate evidence ranges.
    const ranges = finding.evidence.map(a => sourcePieces(source, a));
    const pieces = ranges.flat();
    const refs = finding.reference.match(/\b\d+:\d+\b/g) ?? [];
    if (!refs.length || refs.some(ref => !pieces.some(p => p.reference === ref))) problems.push("A review finding's reference does not match its evidence.");
    const plainQuote = coursePlain(finding.quote);
    if (finding.quoteFrom === "lpf" ? !plainQuote.trim() || !ranges.some(range =>
      range.map(piece => piece.text).join(" ").includes(plainQuote))
      : finding.quoteFrom !== "proposal" || !proposalStrings.some(s => s.includes(finding.quote))) problems.push(`A review finding at ${finding.reference} quotes words absent from its declared source or exact proposal.`);
  }
  return problems;
}
