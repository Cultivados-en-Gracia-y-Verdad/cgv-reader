import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { parsePublishedNativeMacula } from "./published-macula.ts";

/** Synthetic format examples only; no canonical MACULA dataset is stored in Reader. */
function fixture() {
  const sha = (text: string) => createHash("sha256").update(text).digest("hex");
  const ids = ["1:1!1", "1:1!2", "1:1!3"], reader = ["n99001001001", "n99001001002", "n99001001003"];
  const tokensRaw = ids.map((_, i) => JSON.stringify({ book: "fixture", ch: 1, vs: 1, tok: i + 1, surface: `synthetic${i}`, lemma: "fixture", morph: "N-----NSM-" })).join("\n");
  const alignment: any = { bookId: "fixture", readerTokenBridge: { schema: "lpf-tr-to-reader-token-bridge-v1", bridgeSha256: "c".repeat(64), canonicalTokenCount: 4, unmappedCanonicalTokenCount: 2,
    mappingPolicy: "exact-normalized-greek-forced-or-unique-v1", referenceRevision: "a".repeat(40), sourceTokenBasis: "Synthetic TR1894", readerTokenBasis: "Synthetic SBLGNT", mappedReaderTokenCount: 2 },
    links: [{ reference: "Prueba 1:1", units: reader.map((id, i) => ({ unitId: `unit-${i}`, sourceTokenIds: i === 2 ? [] : [id], canonicalSourceTokenIds: [`canonical-${i}`] })) }] };
  const alignmentRaw = JSON.stringify(alignment);
  const upstream = { repository: "Clear-Bible/macula-greek", commit: "a".repeat(40), license: "CC BY 4.0", attribution: "Synthetic attribution.",
    files: { "LICENSE.md": { blob: "b".repeat(40), sha256: "b".repeat(64) }, "SBLGNT/lowfat/fixture.xml": { blob: "c".repeat(40), sha256: "d".repeat(64) } } };
  const statistics = { total: 3, mapped: 3, destinationTokens: 3, groups: 1, groupsReviewed: 0, reviewed: 0, missing: 0, unresolved: 0, ambiguous: 0, excluded: 0, oneToMany: 0, "structurally unavailable": 0, unusedDestination: 0 };
  const destination = { repository: "Cultivados-en-Gracia-y-Verdad/cgv-data", commit: "d".repeat(40), path: "interlinears/NT/fixture.tokens.jsonl", sha256: sha(tokensRaw) };
  const publication: any = { schema: "macula-advisory", schemaVersion: 2, advisoryOnly: true, approval: null, book: "fixture", testament: "NT", dataset: "macula-greek/SBLGNT/lowfat",
    generator: { sha256: "a".repeat(64), lockSha256: "b".repeat(64), version: "0.0.0" },
    version: upstream.commit, upstream, destination, canonicalOrder: ids, treeOrder: [ids[1], ids[0], ids[2]], orderDiffers: true,
    scope: { wholeBook: true, chapter: 1, verses: [1] }, statistics,
    reader: { path: "bibles/LBF/alignments/fixture.alignment.json", sha256: sha(alignmentRaw), joinField: "links[].units[].sourceTokenIds", bridgeSchema: "lpf-tr-to-reader-token-bridge-v1",
      bridgeSha256: "c".repeat(64), readerTokenOrder: reader, linkedReaderTokens: 2, unlinkedReaderTokenIds: [reader[2]], unmappedCanonicalTokens: 2, units: 3, unitsWithoutReaderTokens: 1 },
    terminals: Object.fromEntries(ids.map((id, i) => [id, { state: "mapped", targets: [id], readerTokenIds: [reader[i]], issue: "" }])),
    structuralEvidence: { g1: { children: [ids[1], ids[0], ids[2]], terminals: [ids[1], ids[0], ids[2]], labels: { class: "cl", rule: "synthetic" }, orderDiffers: true } } };
  const inputs = { bookId: "fixture", datasetVersion: "e".repeat(40), tokensRaw, alignmentRaw };
  const encode = () => {
    const raw = JSON.stringify(publication);
    const manifest = { schema: "macula-advisory-manifest", schemaVersion: 1, book: "fixture", path: "advisories/macula/fixture.macula-advisory.json", lpfEvidence: { lpfScope: publication.lpfEvidence?.lpfScope }, sha256: sha(raw), upstream, destination, generator: publication.generator, statistics: publication.statistics };
    return { raw, manifestRaw: JSON.stringify(manifest) };
  };
  return { publication, inputs, encode, parse: () => { const e = encode(); return parsePublishedNativeMacula(e.raw, e.manifestRaw, inputs); } };
}

test("native publication is checksum-bound, whole-book and separately identified from TR grammar", async () => {
  const f = fixture(); const result = await f.parse();
  assert.equal(result.kind, "native-sblgnt"); assert.equal(result.tokens.length, 3);
  assert.equal(result.unmappedCanonicalTokens, 2); assert.equal(result.partialGroups, 1);
  assert.deepEqual(result.groups[0].terminalIds, ["1:1!2", "1:1!1", "1:1!3"]);
  assert.equal(result.publication.approval, null); assert.ok(result.warnings.some(w => /unreviewed SBLGNT/.test(w)));
});

test("native group tree order and Scripture reading order remain separate witnesses", async () => {
  const f = fixture(); f.publication.structuralEvidence.g1.orderDiffers = false;
  await assert.rejects(f.parse(), /source order differs/);
  const g = fixture(); g.publication.structuralEvidence.g1.terminals = g.publication.canonicalOrder;
  await assert.rejects(g.parse(), /terminal accounting/);
});

test("mismatched source bytes or publication manifest fail closed", async () => {
  const f = fixture(), encoded = f.encode();
  await assert.rejects(parsePublishedNativeMacula(encoded.raw + " ", encoded.manifestRaw, f.inputs), /checksum mismatch/);
  await assert.rejects(parsePublishedNativeMacula(encoded.raw, encoded.manifestRaw, { ...f.inputs, tokensRaw: f.inputs.tokensRaw + "\n" }), /checksum mismatch/);
  await assert.rejects(parsePublishedNativeMacula(encoded.raw, encoded.manifestRaw, { ...f.inputs, alignmentRaw: f.inputs.alignmentRaw + " " }), /binding mismatch/);
});

test("missing and duplicated native terminals cannot be accepted as full coverage", async () => {
  const f = fixture(); f.publication.canonicalOrder.pop();
  await assert.rejects(f.parse(), /terminal inventory/);
  const g = fixture(); g.publication.treeOrder[2] = g.publication.treeOrder[0];
  await assert.rejects(g.parse(), /terminal inventory/);
});

test("published bridge gaps must match actual alignment joins", async () => {
  const f = fixture(); f.publication.reader.linkedReaderTokens = 3;
  await assert.rejects(f.parse(), /coverage disagrees/);
  const g = fixture(); g.publication.reader.unmappedCanonicalTokens = 0;
  await assert.rejects(g.parse(), /coverage disagrees/);
});

test("an arbitrary structural child or approval cannot be silently interpreted", async () => {
  const f = fixture(); f.publication.structuralEvidence.g1.children[0] = "invented";
  await assert.rejects(f.parse(), /missing structural child/);
  const g = fixture(); g.publication.approval = { approved: true };
  await assert.rejects(g.parse(), /approval contract/);
});

test("published v2 requires its own mapping policy and separate Reader field", async () => {
  const f = fixture(), alignment = JSON.parse(f.inputs.alignmentRaw);
  const bridge = alignment.readerTokenBridge;
  f.publication.reader.bridgeSchema = bridge.schema = "lpf-tr-to-reader-token-bridge-v2";
  bridge.readerSourceTokenField = "sourceTokenIds";
  bridge.canonicalSourceTokenField = "canonicalSourceTokenIds";
  const bind = () => {
    f.inputs.alignmentRaw = JSON.stringify(alignment);
    f.publication.reader.sha256 = createHash("sha256").update(f.inputs.alignmentRaw).digest("hex");
  };
  bind();
  await assert.rejects(f.parse(), /binding mismatch/);
  bridge.mappingPolicy = "exact-normalized-greek-forced-or-unique-plus-reviewed-one-to-many-v2";
  bind();
  assert.equal((await f.parse()).tokens.length, 3);
  bridge.readerSourceTokenField = "canonicalSourceTokenIds";
  bind();
  await assert.rejects(f.parse(), /binding mismatch/);
});

function lexicalFixture() {
  const f = fixture(), p = f.publication;
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  const alignment = JSON.parse(f.inputs.alignmentRaw);
  const units = alignment.links[0].units;
  units.forEach((u: any, i: number) => Object.assign(u, { charStart: i, charEnd: i + 1, surface: "abc"[i] }));
  Object.assign(f.inputs, { alignmentRaw: JSON.stringify(alignment), lpfRaw: "abc" });
  p.reader.sha256 = hash(f.inputs.alignmentRaw);
  p.lpfEvidence = {
    schema: "lpf-macula-evidence", schemaVersion: 1, version: "1.0.0", status: "machine-unreviewed",
    inputs: { inputs: { [p.destination.path]: p.destination.sha256, [p.reader.path]: p.reader.sha256, "bibles/LBF/fixture.lbf.md": hash("abc") } },
    sourceWordAttributes: Object.fromEntries(p.canonicalOrder.map((id: string) => [id, {}])), sourceGroupAttributes: {},
    units: units.map((u: any, i: number) => ({ ...u, reference: "Prueba 1:1", publishedCoverage: i === 2 ? "absent" : "full",
      supplement: i !== 2 ? null : { kind: "form", reason: "Synthetic comparison", sourceVerse: "1:1", grammarTransfer: false,
        verifiedTRLink: false, correspondence: { state: "machine-evidence", terminal: "1:1!3", nativeId: p.reader.readerTokenOrder[2],
          surface: "synthetic2", lemma: "fixture", nativeGroupPath: ["g1"] } } })),
    statistics: { accountedUnits: 3, published: { full: 2, partial: 0, absent: 1 }, newVerifiedLinks: 0,
      supplementalUnits: 1, distinctSupplementalTerminals: 1, classifications: { form: 1 } }
  };
  return f;
}

test("a lexical comparison is visible without adding a Reader join or completing a group", async () => {
  const r = await lexicalFixture().parse();
  assert.equal(r.lexicalReview?.gaps[0].candidate, "synthetic2");
  assert.equal(r.tokens[2].linked, false);
  assert.equal(r.groups[0].completeReaderBridge, false);
});

test("rejects stale, unsafe or inconsistent lexical evidence even with a matching manifest", async () => {
  for (const mutate of [
    (e: any) => e.schemaVersion++,
    (e: any) => e.status = "approved",
    (e: any) => e.inputs.inputs["bibles/LBF/fixture.lbf.md"] = "0".repeat(64),
    (e: any) => e.units[0].charStart++,
    (e: any) => e.units[0].surface = "wrong",
    (e: any) => e.units[0].sourceTokenIds = [],
    (e: any) => e.units[0].canonicalSourceTokenIds = [],
    (e: any) => e.units[2].supplement.grammarTransfer = true,
    (e: any) => e.units[2].supplement.verifiedTRLink = true,
    (e: any) => e.units[2].supplement.correspondence.nativeId = "wrong",
    (e: any) => e.units[2].supplement.correspondence.nativeGroupPath = ["g2"],
    (e: any) => e.statistics.published.full++
  ]) {
    const f = lexicalFixture(); mutate(f.publication.lpfEvidence);
    await assert.rejects(f.parse(), /Invalid published MACULA/);
  }
});

test("LPF coverage uses a separately declared inventory without renumbering native tokens", async () => {
  const f = lexicalFixture();
  const e = f.publication.lpfEvidence;
  e.lpfScope = { wholeBook: true, chapter: 1, verses: [2] };
  const alignment = JSON.parse(f.inputs.alignmentRaw);
  alignment.links[0].reference = "Prueba 1:2";
  for (const u of e.units) u.reference = alignment.links[0].reference;
  f.inputs.alignmentRaw = JSON.stringify(alignment);
  f.publication.reader.sha256 = createHash("sha256").update(f.inputs.alignmentRaw).digest("hex");
  e.inputs.inputs[f.publication.reader.path] = f.publication.reader.sha256;
  const result = await f.parse();
  assert.deepEqual(result.lpfReferences, ["1:2"]);
  assert.deepEqual(result.references, ["1:1"]);
  assert.equal(result.tokens[2].linked, false);
  const encoded = f.encode(), manifest = JSON.parse(encoded.manifestRaw);
  delete manifest.lpfEvidence;
  await assert.rejects(parsePublishedNativeMacula(encoded.raw, JSON.stringify(manifest), f.inputs), /LPF scope/);
  e.lpfScope.verses = [1, 2];
  await assert.rejects(f.parse(), /LPF scope differs/);
  e.lpfScope.wholeBook = false;
  await assert.rejects(f.parse(), /invalid LPF scope/);
});

test("published exclusions are bound to the exact advisory, manifest, terminal and feature", async () => {
  const f = lexicalFixture();
  f.publication.lpfEvidence.sourceWordAttributes["1:1!1"] = { morph: "TEST", gender: "synthetic", number: "plural", voice: "active" };
  const { raw, manifestRaw } = f.encode();
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const exclusion = { terminal: "1:1!1", unavailable: "gender", structuredValue: "synthetic", sourceCode: "TEST", publishedCode: "N-----NSM-" };
  const verification = { schema: "macula-verification-manifest", schemaVersion: 1, version: "1.0.0", book: "fixture",
    scope: "LPF lexical advisory", approval: null, grammarTransfer: false, checkedRevision: "e".repeat(40),
    binding: sha("binding"), evidenceSha256: sha("evidence"), advisorySha256: sha(raw), manifestSha256: sha(manifestRaw),
    cases: 2, lexicalCases: 1, blockingCases: 0, finished: true, status: "verified-with-limits", exclusions: [exclusion] };
  const parse = (patch: object) => parsePublishedNativeMacula(raw, manifestRaw, {
    ...f.inputs, verificationRaw: JSON.stringify({ ...verification, ...patch })
  });
  assert.deepEqual((await parse({})).withheldMorphology, ["1:1!1"]);
  const number = { ...exclusion, unavailable: "number", structuredValue: "plural" };
  const voice = { ...exclusion, unavailable: "voice", structuredValue: "active" };
  const combined = await parse({ cases: 4, exclusions: [exclusion, number, voice] });
  assert.deepEqual(combined.withheldMorphology, ["1:1!1"]);
  assert.equal(combined.warnings.filter(w => w.includes("verification excludes")).length, 3);
  await assert.rejects(parse({ cases: 3, exclusions: [number, number] }), /verification/);
  await assert.rejects(parse({ exclusions: [{ ...voice, unavailable: "mood" }] }), /verification/);
  for (const patch of [{ advisorySha256: sha("old") }, { manifestSha256: sha("old") }, { book: "other" },
    { grammarTransfer: true }, { exclusions: [] }, { exclusions: [{...exclusion, structuredValue: "wrong"}] }])
    await assert.rejects(parse(patch), /verification/);
});
