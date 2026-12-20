import type { LexicalReview } from "../../../../packages/compiler/src/course-readiness";
/** Consumer for the publisher's native SBLGNT advisory. This does not create TR syntax. */
export interface PublishedMaculaToken {
  id: string; readerTokenId: string; reference: string; surface: string; lemma: string; morphology: string; linked: boolean;
}
export interface PublishedMaculaGroup {
  id: string; children: string[]; terminalIds: string[]; labels: Record<string, string>; completeReaderBridge: boolean;
}
export interface PublishedNativeMacula {
  kind: "native-sblgnt"; bookId: string; schema: "macula-advisory"; schemaVersion: 2;
  lexicalReview?: LexicalReview;
  lpfReferences?: string[];
  withheldMorphology?: string[];
  publication: Record<string, unknown>; manifest: Record<string, unknown>;
  tokens: PublishedMaculaToken[]; groups: PublishedMaculaGroup[]; references: string[];
  canonicalTokenCount: number; unmappedCanonicalTokens: number; unlinkedReaderTokenIds: string[];
  unitsWithoutReaderTokens: number; partialGroups: number; warnings: string[];
}
interface Inputs { verificationRaw?: string; lpfRaw?: string; bookId: string; tokensRaw: string; alignmentRaw: string; datasetVersion: string }
const fail = (message: string): never => { throw new Error(`Invalid published MACULA advisory: ${message}`); };
const row = (value: unknown, label: string): Record<string, any> => value && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, any> : fail(`${label} must be an object`);
const strings = (value: unknown, label: string): string[] => Array.isArray(value) && value.every(v => typeof v === "string")
  ? value : fail(`${label} must be a string list`);
const equal = (a: string[], b: string[]) => JSON.stringify(a) === JSON.stringify(b);
const sha40 = (value: unknown) => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const sha64 = (value: unknown) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function parsePublishedNativeMacula(raw: string, manifestRaw: string, inputs: Inputs): Promise<PublishedNativeMacula> {
  const p = row(JSON.parse(raw), "publication"), manifest = row(JSON.parse(manifestRaw), "manifest");
  if (p.schema !== "macula-advisory" || p.schemaVersion !== 2) throw new Error("Unsupported published MACULA structural format.");
  if (p.book !== inputs.bookId || manifest.book !== inputs.bookId || p.testament !== "NT" || p.dataset !== "macula-greek/SBLGNT/lowfat"
    || p.advisoryOnly !== true || p.approval !== null) fail("unsupported book, source basis or approval contract");
  if (!sha40(inputs.datasetVersion) || !sha40(p.version) || p.upstream?.commit !== p.version
    || p.upstream?.repository !== "Clear-Bible/macula-greek" || p.upstream?.license !== "CC BY 4.0"
    || typeof p.upstream.attribution !== "string" || !p.upstream.attribution.trim()) fail("missing immutable provenance or attribution");
  const files = row(p.upstream.files, "upstream files");
  if (!files["LICENSE.md"] || Object.keys(files).length < 2 || Object.values(files).some(v => !sha40(v?.blob) || !sha64(v?.sha256))) fail("upstream file provenance is incomplete");
  const [advisorySha, tokenSha, alignmentSha] = await Promise.all([sha256(raw), sha256(inputs.tokensRaw), sha256(inputs.alignmentRaw)]);
  if (!sha64(p.generator?.sha256) || !sha64(p.generator?.lockSha256) || typeof p.generator?.version !== "string") fail("generator provenance is incomplete");
  if (manifest.schema !== "macula-advisory-manifest" || manifest.schemaVersion !== 1
    || manifest.path !== `advisories/macula/${inputs.bookId}.macula-advisory.json` || manifest.sha256 !== advisorySha
    || manifest.upstream?.commit !== p.version || manifest.destination?.sha256 !== tokenSha
    || JSON.stringify(manifest.upstream) !== JSON.stringify(p.upstream) || JSON.stringify(manifest.destination) !== JSON.stringify(p.destination)
    || JSON.stringify(manifest.generator) !== JSON.stringify(p.generator)
    || p.destination?.sha256 !== tokenSha || p.destination?.repository !== "Cultivados-en-Gracia-y-Verdad/cgv-data"
    || p.destination?.path !== `interlinears/NT/${inputs.bookId}.tokens.jsonl` || !sha40(p.destination?.commit)) fail("manifest, destination or file checksum mismatch");
  const alignment = row(JSON.parse(inputs.alignmentRaw), "alignment"), bridge = row(alignment.readerTokenBridge, "Reader bridge");
  const bridgePolicyMatches =
    (bridge.schema === "lpf-tr-to-reader-token-bridge-v1" && bridge.mappingPolicy === "exact-normalized-greek-forced-or-unique-v1")
    || (bridge.schema === "lpf-tr-to-reader-token-bridge-v2"
      && bridge.mappingPolicy === "exact-normalized-greek-forced-or-unique-plus-reviewed-one-to-many-v2"
      && bridge.readerSourceTokenField === "sourceTokenIds" && bridge.canonicalSourceTokenField === "canonicalSourceTokenIds");
  if (alignment.bookId !== inputs.bookId || p.reader?.path !== `bibles/LBF/alignments/${inputs.bookId}.alignment.json`
    || p.reader?.sha256 !== alignmentSha || p.reader?.joinField !== "links[].units[].sourceTokenIds"
    || !bridgePolicyMatches || bridge.schema !== p.reader.bridgeSchema
    || p.reader?.bridgeSha256 !== bridge.bridgeSha256 || !sha64(bridge.bridgeSha256)
    || !Number.isSafeInteger(bridge.canonicalTokenCount) || bridge.canonicalTokenCount <= 0
    || bridge.referenceRevision !== p.version
    || typeof bridge.sourceTokenBasis !== "string" || !bridge.sourceTokenBasis.includes("TR1894")
    || typeof bridge.readerTokenBasis !== "string" || !bridge.readerTokenBasis.includes("SBLGNT")
    || !Number.isSafeInteger(bridge.unmappedCanonicalTokenCount) || bridge.unmappedCanonicalTokenCount < 0) fail("published alignment or Reader bridge binding mismatch");
  const spine = inputs.tokensRaw.trim().split(/\r?\n/).map(line => row(JSON.parse(line), "destination token"));
  const destination = new Map<string, Record<string, any>>();
  for (const token of spine) {
    const n = token.tok ?? token.w;
    if (token.book !== inputs.bookId || ![token.ch, token.vs, n].every(x => Number.isSafeInteger(x) && x > 0)
      || typeof token.surface !== "string" || typeof token.morph !== "string") fail("invalid destination token");
    const key = `${token.ch}:${token.vs}!${n}`;
    if (destination.has(key)) fail("duplicate destination token"); destination.set(key, token);
  }
  const canonical = strings(p.canonicalOrder, "canonical order"), treeOrder = strings(p.treeOrder, "tree order");
  if (!equal(canonical, [...destination.keys()]) || canonical.length !== new Set(canonical).size
    || treeOrder.length !== canonical.length || new Set(treeOrder).size !== canonical.length
    || treeOrder.some(id => !destination.has(id))) fail("native terminal inventory is incomplete, reordered or duplicated");
  const terminalRows = row(p.terminals, "terminals");
  if (Object.keys(terminalRows).length !== canonical.length || Object.keys(terminalRows).some(id => !destination.has(id))) fail("terminal accounting differs from the published destination");
  if (!Array.isArray(alignment.links)) fail("published alignment links are missing");
  const readerOrder = strings(p.reader.readerTokenOrder, "Reader token order");
  if (readerOrder.length !== canonical.length || new Set(readerOrder).size !== canonical.length) fail("Reader token inventory is incomplete");
  const sourceUnitIds = new Set<string>(), linked = new Set<string>(); let unitCount = 0, withoutReader = 0;
  for (const link of alignment.links) for (const unit of link.units ?? []) {
    unitCount++;
    if (typeof unit.unitId !== "string" || sourceUnitIds.has(unit.unitId)) fail("duplicate or missing published unit identifier"); sourceUnitIds.add(unit.unitId);
    const ids = strings(unit.sourceTokenIds, "published Reader-token join");
    if (!ids.length) withoutReader++;
    for (const id of ids) { if (!readerOrder.includes(id)) fail("alignment refers outside the native Reader spine"); linked.add(id); }
  }
  const unlinked = readerOrder.filter(id => !linked.has(id));
  if (!equal(unlinked, strings(p.reader.unlinkedReaderTokenIds, "unlinked Reader tokens")) || p.reader.linkedReaderTokens !== linked.size
    || p.reader.units !== unitCount || p.reader.unitsWithoutReaderTokens !== withoutReader
    || p.reader.unmappedCanonicalTokens !== bridge.unmappedCanonicalTokenCount || bridge.mappedReaderTokenCount !== linked.size
    || bridge.canonicalTokenCount !== linked.size + bridge.unmappedCanonicalTokenCount) fail("published Reader coverage disagrees with the alignment");
  const tokens: PublishedMaculaToken[] = canonical.map((id, i) => {
    const terminal = row(terminalRows[id], `terminal ${id}`), target = destination.get(id)!;
    if (terminal.state !== "mapped" || !equal(strings(terminal.targets, "terminal targets"), [id])
      || !equal(strings(terminal.readerTokenIds, "Reader token IDs"), [readerOrder[i]]) || terminal.issue !== "") fail(`unresolved or unsupported terminal ${id}`);
    const nativeRef = /^(\d+):(\d+)!(\d+)$/.exec(id)!;
    const readerRef = /^n\d{2}(\d{3})(\d{3})(\d{3})$/.exec(readerOrder[i]);
    if (!readerRef || readerRef.slice(1).some((part, j) => Number(part) !== Number(nativeRef[j + 1]))) fail("native and Reader coordinates disagree");
    return { id, readerTokenId: readerOrder[i], reference: `${target.ch}:${target.vs}`, surface: target.surface,
      lemma: typeof target.lemma === "string" ? target.lemma : "", morphology: target.morph, linked: linked.has(readerOrder[i]) };
  });
  const groupRows = row(p.structuralEvidence, "structural groups"), parents = new Map<string, number>();
  const groups: PublishedMaculaGroup[] = Object.entries(groupRows).map(([id, value]) => {
    if (!/^g\d+$/.test(id)) fail("unsupported structural group identity");
    const group = row(value, `group ${id}`), labels = row(group.labels, `labels ${id}`);
    if (Object.keys(labels).some(key => !["class", "rule", "role", "type"].includes(key)) || Object.values(labels).some(v => typeof v !== "string")) fail("unsupported structural labels");
    const children = strings(group.children, `children ${id}`), terminalIds = strings(group.terminals, `terminals ${id}`);
    if (!children.length || !terminalIds.length || terminalIds.some(t => !destination.has(t))) fail("empty or unrecognized structural group");
    for (const child of children) {
      if (!destination.has(child) && !Object.prototype.hasOwnProperty.call(groupRows, child)) fail("missing structural child");
      parents.set(child, (parents.get(child) ?? 0) + 1);
      if (parents.get(child)! > 1) fail("duplicated structural child");
    }
    return { id, children, terminalIds, labels, completeReaderBridge: terminalIds.every(t => linked.has(readerOrder[canonical.indexOf(t)])) };
  });
  const groupsById = new Map(groups.map(g => [g.id, g])), visiting = new Set<string>(), visited = new Set<string>();
  const walk = (id: string): string[] => {
    if (destination.has(id)) return [id];
    if (visiting.has(id)) fail("cyclic syntax tree");
    visiting.add(id); const group = groupsById.get(id)!;
    const leaves = group.children.flatMap(walk);
    const textual = canonical.filter(token => leaves.includes(token));
    if (leaves.length !== new Set(leaves).size || !equal(leaves, group.terminalIds)
      || groupRows[id].orderDiffers !== !equal(leaves, textual)) fail("structural terminal accounting or source order differs");
    visiting.delete(id); visited.add(id); return leaves;
  };
  const roots = groups.filter(g => !parents.has(g.id)).sort((a,b) => treeOrder.indexOf(a.terminalIds[0]) - treeOrder.indexOf(b.terminalIds[0]));
  const leaves = roots.flatMap(g => walk(g.id));
  if (visited.size !== groups.length || !equal(leaves, treeOrder) || leaves.length !== canonical.length
    || p.orderDiffers !== !equal(treeOrder, canonical)) fail("syntax forest does not account for the complete native text");
  const statistics = p.statistics;
  if (statistics?.total !== tokens.length || statistics?.mapped !== tokens.length || statistics?.destinationTokens !== tokens.length
    || statistics?.groups !== groups.length || statistics?.groupsReviewed !== 0 || statistics?.reviewed !== 0
    || ["missing", "unresolved", "ambiguous", "excluded", "oneToMany", "structurally unavailable", "unusedDestination"].some(key => statistics[key] !== 0)
    || JSON.stringify(statistics) !== JSON.stringify(manifest.statistics)) fail("published coverage or review statistics disagree");
  const references = [...new Set(tokens.map(t => t.reference))];
  if (p.scope?.wholeBook !== true || !Number.isSafeInteger(p.scope?.chapter) || !Array.isArray(p.scope?.verses)
    || !equal(references, p.scope.verses.map((verse: number) => `${p.scope.chapter}:${verse}`))) fail("unsupported or incomplete declared scope");
  const partialGroups = groups.filter(g => !g.completeReaderBridge).length;
  const warnings = ["MACULA supplies unreviewed SBLGNT structural evidence. It is a second witness, not an approved TR/LPF clause analysis.",
    `${bridge.unmappedCanonicalTokenCount} TR tokens have no published Reader-token bridge; no MACULA syntax is inferred for them.`,
    `${unlinked.length} native Reader tokens and ${partialGroups} structural groups have incomplete LPF connections. These limits remain visible in the review draft.`];
  const review = await lexicalReview(p, alignment, inputs, tokens, groups);
  if (review) warnings.push(`${inputs.verificationRaw === undefined ? "LPF lexical evidence is machine-unreviewed." : "Published verification covers lexical comparisons only."} ${review.partial} partial and ${review.absent} absent connections remain withheld. The ${review.candidates} proposed comparisons establish no TR links or grammatical roles.`);
  // Native verse numbering stays intact. Only a published, independently
  // scoped LPF inventory can supply different references for LPF coverage.
  const scope = p.lpfEvidence?.lpfScope;
  let lpfReferences: string[] | undefined;
  if (scope !== undefined || manifest.lpfEvidence?.lpfScope !== undefined) {
    if (!review || scope?.wholeBook !== true || !Number.isSafeInteger(scope.chapter) || scope.chapter < 1
      || !Array.isArray(scope.verses) || !scope.verses.length
      || scope.verses.some((v: number, i: number) => !Number.isSafeInteger(v) || v <= (scope.verses[i-1] ?? 0))
      || JSON.stringify(scope) !== JSON.stringify(manifest.lpfEvidence?.lpfScope)) fail("invalid LPF scope");
    const declared: string[] = scope.verses.map((v: number) => `${scope.chapter}:${v}`);
    const aligned = [...new Set<string>(p.lpfEvidence.units.map((u: {reference: string}) =>
      /(\d+:\d+)$/.exec(u.reference)?.[1] ?? ""))];
    if (!equal(declared, aligned)) fail("LPF scope differs from aligned units");
    lpfReferences = declared;
    if (!equal(declared, references)) warnings.push(
      `LPF has ${declared.length} verses and SBLGNT has ${references.length}. Each retains its published numbering. Lexical comparisons do not establish grammatical links.`);
  }
  const withheldMorphology: string[] = [];
  if (inputs.verificationRaw !== undefined) {
    const v = row(JSON.parse(inputs.verificationRaw), "verification manifest");
    if (!review || v.schema !== "macula-verification-manifest" || v.schemaVersion !== 1 || v.version !== "1.0.0"
      || v.book !== inputs.bookId || v.approval !== null || v.grammarTransfer !== false || v.scope !== "LPF lexical advisory"
      || !sha40(v.checkedRevision) || !sha64(v.binding) || !sha64(v.evidenceSha256)
      || v.advisorySha256 !== advisorySha || v.manifestSha256 !== await sha256(manifestRaw)
      || !Array.isArray(v.exclusions) || v.finished !== true || v.blockingCases !== 0
      || v.status !== (v.exclusions.length ? "verified-with-limits" : "verified")
      || v.lexicalCases !== review.gaps.length || v.cases !== v.lexicalCases + v.exclusions.length)
      fail("invalid or stale lexical verification manifest");
    const seen = new Set<string>();
    for (const item of v.exclusions) {
      const x = row(item, "excluded feature"), key = x.terminal + "/" + x.unavailable;
      const attrs = p.lpfEvidence.sourceWordAttributes[x.terminal];
      const token = tokens.find(t => t.id === x.terminal);
      if (!token || !attrs || seen.has(key) || !["case","gender","tense","voice","number"].includes(x.unavailable)
        || !x.sourceCode || !x.structuredValue || token.morphology !== x.publishedCode
        || attrs.morph !== x.sourceCode || attrs[x.unavailable] !== x.structuredValue
        || p.lpfEvidence.units.some((u: any) => u.supplement?.correspondence?.terminal === x.terminal))
        fail("invalid lexical verification exclusion");
      seen.add(key);
      if (!withheldMorphology.includes(token!.id)) withheldMorphology.push(token!.id);
      warnings.push(`Published lexical verification excludes ${x.unavailable} at ${x.terminal}. The combined morphology code is withheld from course evidence.`);
    }
  }
  return { withheldMorphology, lpfReferences, lexicalReview: review, kind: "native-sblgnt", bookId: inputs.bookId, schema: "macula-advisory", schemaVersion: 2, publication: p, manifest,
    tokens, groups, references, canonicalTokenCount: bridge.canonicalTokenCount, unmappedCanonicalTokens: bridge.unmappedCanonicalTokenCount,
    unlinkedReaderTokenIds: unlinked, unitsWithoutReaderTokens: withoutReader, partialGroups, warnings };
}

// Lexical comparisons never contribute token joins, syntactic witnesses or clause answers.
async function lexicalReview(p: Record<string, any>, alignment: Record<string, any>, inputs: Inputs,
  tokens: PublishedMaculaToken[], groups: PublishedMaculaGroup[]): Promise<LexicalReview | undefined> {
  if (p.lpfEvidence === undefined) return;
  const e = row(p.lpfEvidence, "LPF evidence");
  if (e.schema !== "lpf-macula-evidence" || e.schemaVersion !== 1 || e.version !== "1.0.0"
    || e.status !== "machine-unreviewed") fail("unsupported MACULA lexical evidence format or review status");
  const hashes = row(e.inputs?.inputs, "lexical inputs");
  if (hashes[p.destination.path] !== p.destination.sha256 || hashes[p.reader.path] !== p.reader.sha256
    || typeof inputs.lpfRaw !== "string" || hashes[`bibles/LBF/${inputs.bookId}.lbf.md`] !== await sha256(inputs.lpfRaw))
    fail("lexical evidence does not match selected LPF, alignment or token spine");
  const words = new Map(tokens.map(t => [t.id, t]));
  const nodes = new Map(groups.map(g => [g.id, g]));
  for (const [attributes, inventory] of [[e.sourceWordAttributes, words], [e.sourceGroupAttributes, nodes]] as const) {
    for (const [id, attrs] of Object.entries(row(attributes, "native attributes"))) {
      if (!inventory.has(id) || Object.values(row(attrs, id)).some(v => typeof v !== "string")) fail("invalid native attributes");
    }
  }
  if (Object.keys(e.sourceWordAttributes).length !== words.size) fail("incomplete native word attributes");
  const expected = alignment.links.flatMap((link: any) => link.units.map((unit: any) => ({ unit, reference: link.reference })));
  if (!Array.isArray(e.units) || e.units.length !== expected.length) fail("incomplete lexical units");
  const review: LexicalReview = { full: 0, partial: 0, absent: 0, candidates: 0, gaps: [] };
  const terminals = new Set<string>(), counts = new Map<string, number>();
  for (const [index, { unit, reference }] of expected.entries()) {
    const u = row(e.units[index], "lexical unit");
    const coverage = !unit.sourceTokenIds.length ? "absent"
      : unit.sourceTokenIds.length === unit.canonicalSourceTokenIds.length ? "full" : "partial";
    if (["surface", "sourceTokenIds", "canonicalSourceTokenIds"].some(key =>
      key in u && JSON.stringify(u[key]) !== JSON.stringify(unit[key]))) fail("conflicting lexical unit fields");
    if (u.unitId !== unit.unitId || u.reference !== reference || u.charStart !== unit.charStart || u.charEnd !== unit.charEnd
      || u.publishedCoverage !== coverage || !Number.isSafeInteger(u.charStart) || u.charStart < 0
      || !Number.isSafeInteger(u.charEnd) || u.charEnd <= u.charStart) fail("lexical unit differs from published alignment");
    review[coverage]++;
    if (coverage === "full") {
      if (u.supplement !== null) fail("unexpected lexical supplement");
      continue;
    }
    const s = row(u.supplement, "lexical supplement");
    if (s.grammarTransfer !== false || s.verifiedTRLink !== false || typeof s.reason !== "string" || !s.reason.trim()
      || !["boundary","difference","form","lemma","lexical","shared"].includes(s.kind)
      || !tokens.some(t => t.reference === s.sourceVerse)) fail("invalid or unsafe lexical supplement");
    counts.set(s.kind, (counts.get(s.kind) ?? 0) + 1);
    let candidate = null;
    if (s.correspondence !== null) {
      const c = row(s.correspondence, "lexical candidate"), token = words.get(c.terminal);
      const path = strings(c.nativeGroupPath, "candidate group path");
      const normalize = (word: string) => word.normalize("NFC").replace(/^[\s⸀⸂⸃.,·’—;;:!?]+|[\s⸀⸂⸃.,·’—;;:!?]+$/gu, "");
      if (!token || c.state !== "machine-evidence" || token.readerTokenId !== c.nativeId || token.lemma !== c.lemma
        || token.reference !== s.sourceVerse || typeof c.surface !== "string" || normalize(token.surface) !== normalize(c.surface)
        || !path.length || path.some((id, i) => !nodes.get(id)?.children.includes(path[i+1] ?? c.terminal)))
        fail("invalid native lexical candidate");
      terminals.add(c.terminal); review.candidates++; candidate = c.surface;
    }
    review.gaps.push({ unitId: unit.unitId, reference, surface: unit.surface, coverage, reason: s.reason,
      kind: s.kind, sourceVerse: s.sourceVerse, candidate });
  }
  const stats = row(e.statistics, "lexical statistics");
  if (stats.newVerifiedLinks !== 0 || stats.accountedUnits !== expected.length || stats.supplementalUnits !== review.candidates
    || stats.distinctSupplementalTerminals !== terminals.size || Object.keys(row(stats.classifications, "classifications")).length !== counts.size
    || [...counts].some(([kind, n]) => stats.classifications[kind] !== n)
    || (["full","partial","absent"] as const).some(key => stats.published?.[key] !== review[key])) fail("lexical statistics disagree");
  return review;
}
