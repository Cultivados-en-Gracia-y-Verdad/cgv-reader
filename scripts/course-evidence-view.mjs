/** Compact, mechanically derived reading view. The selected cgv-data remains the data source. */
function spans(anchors = []) {
  const merged = [];
  for (const a of [...anchors].sort((a,b) => a.start - b.start || a.end - b.end)) {
    const last = merged.at(-1);
    if (last && a.start <= last.end + 1) last.end = Math.max(last.end, a.end);
    else merged.push({ start: a.start, end: a.end });
  }
  return merged.map(a => a.start === a.end ? `${a.start}` : `${a.start}–${a.end}`).join(", ") || "none";
}
export function courseEvidenceView(inputs) {
  const { source, advisory } = inputs;
  const lines = [`# Read-only evidence: ${source.title}`, `Dataset: ${source.datasetVersion}`, `Fingerprint: ${source.fingerprint}`,
    `Basis: ${source.originalTextBasis ?? "LPF with published original-language evidence"}`, "", "## Declared source limits", ...(source.dataLimitations ?? []).map(t => `- ${t}`),
    "", "## LPF in Scripture order", "Each indexed display word has witness ID lpf:<number>. Word numbers are GLOBAL across the book, not morphology IDs."];
  const byReference = new Map();
  for (const word of source.words) { const rows = byReference.get(word.reference) ?? []; rows.push(word); byReference.set(word.reference, rows); }
  for (const verse of source.verses) {
    const reference = `${verse.chapter}:${verse.verse}`;
    const words = byReference.get(reference) ?? [];
    lines.push("", `### ${source.title} ${reference} [global words ${words[0]?.n}–${words.at(-1)?.n}]`,
      verse.sourceText ?? verse.text, words.map(w => `${w.n}=${verse.text.slice(w.start, w.end)}`).join(" | "));
  }
  const witnesses = new Map((source.witnesses ?? []).map(w => [w.id, w]));
  lines.push("", "## Published original forms", "Each line gives source-token witness ID, native form/code, and its exact published LPF display-word spans. WITHHELD WORD cannot support an LPF grammatical claim.");
  for (const token of source.morphology ?? []) {
    const witness = witnesses.get(`word:${token.tokenId}`);
    lines.push(`${witness?.id ?? "NO WITNESS"} | ${witness?.basis ?? "published source"} | ${token.surface} | ${token.code} | LPF ${spans(witness?.anchors)}${witness?.usable === false ? " | WITHHELD WORD / DO NOT CITE" : ""}`);
  }
  lines.push("", "## Published structural witnesses", "SBLGNT child/tree order is not Scripture order. Withheld nodes remain visible for audit but may not support LPF/TR grammar. These labels are advisory, not approval.");
  const native = advisory.schema === "macula-advisory" ? advisory.structuralEvidence : null;
  for (const witness of source.witnesses ?? []) if (witness.kind === "macula-node") {
    const group = native?.[witness.id.slice("macula:".length)];
    lines.push(`${witness.id} | ${JSON.stringify(group?.labels ?? {})} | LPF ${spans(witness.anchors)} | children=${JSON.stringify(group?.children ?? [])}${witness.usable === false ? " | WITHHELD / DO NOT CITE" : ""}`);
  }
  const review = inputs.sourceReadiness?.lexicalReview;
  if (review) {
    lines.push("", "## Unreviewed lexical comparisons · DO NOT CITE as LPF/TR grammar",
      "These comparisons grant no new token links. A missing connection is a data limit.");
    for (const gap of review.gaps) lines.push(`${gap.reference} «${gap.surface}» [${gap.unitId}] | ${gap.coverage} | ${gap.kind} | ${gap.candidate ? `possible SBLGNT ${gap.sourceVerse} ${gap.candidate}` : "no candidate"} | ${gap.reason}`);
  }
  lines.push("", "## Inspection", "The full frozen source-evidence.json contains original publication/manifest, alignment offsets, token/source identities and all witness records. This compact view does not generate or repair any alignment.");
  return lines.join("\n");
}
