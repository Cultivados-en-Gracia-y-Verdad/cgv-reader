/** Renders agent-authored analysis against immutable, shared-loader evidence. */
export interface UnitEvidence {
  schema: "cgv.curriculum-unit-evidence";
  schemaVersion: 1;
  bookId: string;
  title: string;
  bibleVersion: "LPF";
  scope: { chapter: number; verseStart: number; verseEnd: number };
  provenance: { datasetCommit: string };
  verses: { chapter: number; verse: number; text: string }[];
  context: { chapter: number; verse: number; text: string }[];
  structuralEvidence: { tokens: { tokenId: string }[] };
}

export interface UnitMovement {
  reference: string;
  quote: string;
  depth: number;
  central?: boolean;
  observation: string;
  reasoning: string;
  explanation: string;
  tokenIds: string[];
  /** Coherent reader-facing explanation, divided into short presentation units. */
  slides?: string[];
}

export interface UnitDraft {
  schema: "cgv.curriculum-unit-draft";
  schemaVersion: 1;
  bookId: string;
  datasetCommit: string;
  scope: UnitEvidence["scope"];
  summary: string;
  localPurpose: string;
  context: string;
  movements: UnitMovement[];
  crossReferences: { reference: string; quote: string; connection: string; limit: string }[];
  synthesis: string;
  authorship: "AI draft; independent verification required";
}

export const plainScripture = (text: string): string => text.replace(/\*/g, "").normalize("NFC");
export const quoteScripture = (text: string): string => `*«${plainScripture(text)}»*`;

export function validateCurriculumDraft(draft: UnitDraft, evidence: UnitEvidence): string[] {
  const problems: string[] = [];
  if (evidence.bibleVersion !== "LPF") problems.push("Curriculum requires published LPF; alternate translations cannot substitute.");
  if (draft.schema !== "cgv.curriculum-unit-draft" || draft.schemaVersion !== 1 || evidence.schema !== "cgv.curriculum-unit-evidence" || evidence.schemaVersion !== 1) problems.push("Unsupported evidence or draft schema.");
  if (draft.bookId !== evidence.bookId || draft.datasetCommit !== evidence.provenance.datasetCommit || JSON.stringify(draft.scope) !== JSON.stringify(evidence.scope)) problems.push("Draft does not bind to the selected evidence revision and scope.");
  const verses = [...evidence.verses, ...evidence.context];
  const tokens = new Set(evidence.structuralEvidence.tokens.map(t => t.tokenId));
  const referencedVerse = (ref: string) => verses.find(v => `${v.chapter}:${v.verse}` === ref);
  const checkQuote = (quote: string, ref: string) => {
    const verse = referencedVerse(ref);
    if (!verse || !quote.trim() || !plainScripture(verse.text).includes(plainScripture(quote))) problems.push(`Quotation does not match published LPF at ${ref}: ${quote}`);
  };
  for (const movement of draft.movements) {
    checkQuote(movement.quote, movement.reference);
    if (!Number.isInteger(movement.depth) || movement.depth < 0 || movement.depth > 2) problems.push("Unsupported indentation depth.");
    if (!movement.tokenIds.length || movement.tokenIds.some(id => !tokens.has(id))) problems.push(`Untraceable original-language evidence at ${movement.reference}.`);
    if (movement.slides && (!movement.slides.length || movement.slides.some(slide => !slide.trim()))) problems.push("Explanatory slides must contain text.");
    const [chapter, verse] = movement.reference.split(":").map(Number);
    if (chapter !== evidence.scope.chapter || verse < evidence.scope.verseStart || verse > evidence.scope.verseEnd) problems.push("Main development escapes the selected unit.");
  }
  for (const cross of draft.crossReferences) checkQuote(cross.quote, cross.reference);
  // Prose can quote short Scripture fragments, but cannot silently invent words.
  const allText = [draft.summary, draft.localPurpose, draft.context, draft.synthesis,
    ...draft.movements.flatMap(m => [m.observation, m.reasoning, m.explanation, ...(m.slides ?? [])]),
    ...draft.crossReferences.flatMap(c => [c.connection, c.limit])].join("\n");
  for (const match of allText.matchAll(/«([^»]+)»/g)) {
    if (!verses.some(v => plainScripture(v.text).includes(plainScripture(match[1])))) problems.push(`Unmatched Scripture fragment in analysis: ${match[1]}`);
  }
  return problems;
}

export function renderCurriculumUnit(draft: UnitDraft, evidence: UnitEvidence): string {
  const problems = validateCurriculumDraft(draft, evidence);
  if (problems.length) throw new Error(problems.join("\n"));
  const prose = (text: string) => text.replace(/«([^»]+)»/g, (_, quote: string) => quoteScripture(quote));
  const { chapter, verseStart, verseEnd } = evidence.scope;
  const reference = `${evidence.title} ${chapter}:${verseStart}–${verseEnd}`;
  const lines = [`## ${reference} — ${prose(draft.summary)}`, ""];
  for (const verse of evidence.verses) {
    const ref = `${verse.chapter}:${verse.verse}`;
    lines.push(`#### ${evidence.title} ${ref}`, "", quoteScripture(verse.text), "");
    for (const movement of draft.movements.filter(m => m.reference === ref)) {
      const indent = "    ".repeat(movement.depth);
      const quote = quoteScripture(movement.quote);
      const slides = explanationSlides(movement);
      lines.push(`${indent}- ${movement.central ? `**${quote}**` : quote}`, "");
      for (const [index, slide] of slides.entries()) {
        if (index) lines.push(`${indent}    ---`, "", `${indent}    ${quote}`, "");
        for (const line of prose(slide).split("\n")) lines.push(`${indent}    ${line}`);
        lines.push("");
      }
    }
  }
  for (const cross of draft.crossReferences) lines.push(`${evidence.title} ${cross.reference}: ${quoteScripture(cross.quote)}`, "",
    prose(cross.connection), "", prose(cross.limit), "");
  return lines.join("\n");
}

function explanationSlides(movement: UnitMovement): string[] {
  // Legacy fields remain in the evidence packet; no new prose is manufactured here.
  return movement.slides ?? [...new Set([movement.observation, movement.reasoning, movement.explanation].map(s => s.trim()).filter(Boolean))];
}

/** Accessible large-type preview; content is the same checked draft. */
export function renderCurriculumUnitHtml(draft: UnitDraft, evidence: UnitEvidence): string {
  const problems = validateCurriculumDraft(draft, evidence);
  if (problems.length) throw new Error(problems.join("\n"));
  const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const prose = (text: string) => escape(text).replace(/«([^»]+)»/g, "<em>«$1»</em>");
  const quote = (text: string) => `<em>«${escape(plainScripture(text))}»</em>`;
  const { chapter, verseStart, verseEnd } = evidence.scope;
  const reference = `${evidence.title} ${chapter}:${verseStart}–${verseEnd}`;
  const content = evidence.verses.map(v => `<section class="verse"><h4>${escape(evidence.title)} ${v.chapter}:${v.verse}</h4>
<blockquote>${quote(v.text)}</blockquote>
${draft.movements.filter(m => m.reference === `${v.chapter}:${v.verse}`).map(m => `<div class="movement depth-${m.depth}">
${explanationSlides(m).map(slide => `<section class="slide"><p class="anchor">${m.central ? `<strong>${quote(m.quote)}</strong>` : quote(m.quote)}</p>
<div class="comment">${prose(slide).replace(/\n/g, "<br>")}</div></section>`).join("\n")}</div>`).join("\n")}</section>`).join("\n");
  const cross = draft.crossReferences.map(c => `<section><p>${escape(evidence.title)} ${escape(c.reference)}: ${quote(c.quote)}</p>
<p>${prose(c.connection)}</p><p>${prose(c.limit)}</p></section>`).join("\n");
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="cgv-dataset-commit" content="${escape(draft.datasetCommit)}"><title>${escape(reference)} — borrador CGV</title>
<style>
:root{font-size:24px;color:#242723;background:#f7f4ed;font-family:Georgia,serif;line-height:1.65}
body{margin:0}main{max-width:920px;margin:0 auto;padding:48px 32px 80px}h2{font-size:1.45rem;line-height:1.35;color:#193e42}
h4{font-size:1.1rem;margin-bottom:1rem}.label{font:700 .7rem/1.4 system-ui;letter-spacing:.09em;text-transform:uppercase;color:#5d6863}
blockquote{margin:1.5rem 0;padding:.3rem 1.3rem;border-left:4px solid #b99e63;background:#eee8dc}
.movement{margin:1.8rem 0;padding-top:.35rem;border-top:1px solid #d6d7cd}.depth-1{margin-left:2rem;border-left:3px solid #c4d3d0;padding-left:1.1rem}.depth-2{margin-left:4rem}
.anchor{color:#214d52;font-size:1.08rem}.movement p{margin:.65rem 0}.comment{margin-left:1.25rem}.slide{padding:1rem 0;border-top:1px solid #d6d7cd}
@media(max-width:600px){:root{font-size:20px}main{padding:24px 18px}.depth-1{margin-left:1rem}.depth-2{margin-left:2rem}}
@media print{:root{font-size:13pt;background:white}main{padding:0}.movement{break-inside:avoid}h2{color:inherit}}
</style></head><body><main><p class="label">CGV · Borrador de trabajo</p>
<h2>${escape(reference)} — ${prose(draft.summary)}</h2>
${content}
${cross}
</main></body></html>\n`;
}
