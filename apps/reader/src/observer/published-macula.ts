/** Consumer for the publisher's native SBLGNT advisory. This does not create TR syntax. */
export interface PublishedMaculaToken {
  id: string; readerTokenId: string; reference: string; surface: string; lemma: string; morphology: string; linked: boolean;
}
export interface PublishedMaculaGroup {
  id: string; children: string[]; terminalIds: string[]; labels: Record<string, string>; completeReaderBridge: boolean;
}
export interface PublishedNativeMacula {
  kind: "native-sblgnt"; bookId: string; schema: "macula-advisory"; schemaVersion: 2;
  publication: Record<string, unknown>; manifest: Record<string, unknown>;
  tokens: PublishedMaculaToken[]; groups: PublishedMaculaGroup[]; references: string[];
  canonicalTokenCount: number; unmappedCanonicalTokens: number; unlinkedReaderTokenIds: string[];
  unitsWithoutReaderTokens: number; partialGroups: number; warnings: string[];
}
interface Inputs { bookId: string; tokensRaw: string; alignmentRaw: string; datasetVersion: string }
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
  return { kind: "native-sblgnt", bookId: inputs.bookId, schema: "macula-advisory", schemaVersion: 2, publication: p, manifest,
    tokens, groups, references, canonicalTokenCount: bridge.canonicalTokenCount, unmappedCanonicalTokens: bridge.unmappedCanonicalTokenCount,
    unlinkedReaderTokenIds: unlinked, unitsWithoutReaderTokens: withoutReader, partialGroups, warnings };
}
