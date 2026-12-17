#!/usr/bin/env node
/** Read-only export through the same pinned, version-aware loader as Reader. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createServer } from "vite";
import { assertCurriculumOutput } from "./curriculum-output.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { values } = parseArgs({ options: {
  book: { type: "string" }, range: { type: "string" }, context: { type: "string", default: "" },
  out: { type: "string" }, "data-path": { type: "string" }, "candidate-commit": { type: "string" }
} });
if (!values.book || !values.range || !values.out) throw new Error("Required: --book --range chapter:verse-verse --out <course evidence file>");
const output = assertCurriculumOutput(values.out);
const data = resolve(values["data-path"] ?? process.env.CGV_DATA_PATH ?? resolve(root, "../cgv-data"));
const git = (...args) => execFileSync("git", ["-C", data, ...args], { encoding: "utf8" }).trim();
const pin = JSON.parse(await readFile(resolve(root, "config/cgv-data-version.json"), "utf8"));
const commit = git("rev-parse", "HEAD");
const expected = values["candidate-commit"] ?? pin.commit;
if (!/^[0-9a-f]{40}$/.test(expected ?? "")) throw new Error("An exact immutable dataset commit is required.");
if (commit !== expected) throw new Error(`Dataset checkout ${commit} does not match application pin ${expected}.`);
const protectedPaths = [`bibles/LBF/${values.book}.lbf.md`, `bibles/LBF/alignments/${values.book}.alignment.json`,
  `interlinears/NT/${values.book}.tokens.jsonl`, `advisories/macula/${values.book}.macula-advisory.json`];
for (const path of protectedPaths) {
  git("cat-file", "-e", `HEAD:${path}`);
  git("diff", "--exit-code", "HEAD", "--", path);
}
const parseRange = text => {
  const match = /^(\d+):(\d+)(?:-(\d+))?$/.exec(text);
  if (!match) throw new Error(`Invalid same-chapter range: ${text}`);
  const [, ch, first, last = first] = match;
  if (+first < 1 || +last < +first) throw new Error(`Invalid range: ${text}`);
  return { chapter: +ch, verseStart: +first, verseEnd: +last };
};
const selected = parseRange(values.range);
const contextRanges = values.context ? values.context.split(",").map(parseRange) : [];
const within = (verse, range) => verse.chapter === range.chapter && verse.verse >= range.verseStart && verse.verse <= range.verseEnd;
const hash = text => createHash("sha256").update(text).digest("hex");
process.env.CGV_DATA_PATH = data;
const server = await createServer({ root: resolve(root, "apps/reader"),
  configFile: resolve(root, "apps/reader/vite.config.ts"), server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom" });
try {
  const reader = await server.ssrLoadModule("/src/reader/reader-data.ts");
  const assets = await server.ssrLoadModule("/src/observer/book-assets.ts");
  const core = await server.ssrLoadModule(resolve(root, "packages/core/src/index.ts"));
  if (!values["candidate-commit"] && core.CGV_DATASET_PROVENANCE.gitCommit !== commit) throw new Error("Generated application catalog does not match dataset pin.");
  const book = await reader.loadReaderBook(values.book, "LBF");
  if (book.version !== "LBF") throw new Error("Curriculum requires published LPF; an alternate Bible cannot silently substitute.");
  const advisory = await assets.loadMaculaAdvisory(values.book);
  if (!advisory?.structuralEvidence) throw new Error("Complete published structural evidence is unavailable; curriculum generation cannot assume it exists.");
  const verses = book.verses.filter(v => within(v, selected));
  if (verses.length !== selected.verseEnd - selected.verseStart + 1) throw new Error("Incomplete selected Scripture scope.");
  const context = contextRanges.flatMap(range => {
    const found = book.verses.filter(v => within(v, range));
    if (found.length !== range.verseEnd - range.verseStart + 1) throw new Error("Incomplete context Scripture scope.");
    return found;
  });
  const selectedToken = t => {
    const [chapter, verse] = t.readerTokenId.split(":").map(Number);
    return within({ chapter, verse }, selected);
  };
  const evidence = advisory.structuralEvidence;
  const tokens = evidence.tokens.filter(selectedToken);
  if (!tokens.length || tokens.length !== evidence.tokens.length) throw new Error("This exporter requires a structural package coextensive with the requested unit.");
  for (const verse of verses) {
    if (!tokens.some(t => t.readerTokenId.startsWith(`${verse.chapter}:${verse.verse}:`))) throw new Error("Structural evidence omits a selected verse.");
  }
  const alignmentRaw = assets.loadLbfAlignmentRaw(values.book);
  const alignment = JSON.parse(alignmentRaw);
  const packet = {
    schema: "cgv.curriculum-unit-evidence", schemaVersion: 1, generated: true, editableScripture: false,
    bookId: values.book, title: book.title, bibleVersion: book.versionLabel, scope: selected,
    provenance: { datasetId: "cgv-data", datasetCommit: commit, lpfSourceCommit: alignment.sourceCommit,
      mode: values["candidate-commit"] ? "local-publisher-candidate" : "application-pinned-release",
      applicationPin: pin.commit, catalogCommit: core.CGV_DATASET_PROVENANCE.gitCommit,
      macula: advisory.source, textSha256: hash(assets.loadLbfRaw(values.book)), alignmentSha256: hash(alignmentRaw),
      tokenSpineSha256: hash(await assets.loadTokensRaw(values.book)) },
    verses, context, clauses: advisory.clauses, structuralEvidence: evidence,
    policy: { sources: ["Published LPF Scripture and alignment", "TR1894 text", "Robinson morphology", "Pinned MACULA structural comparison"],
      externalCommentaries: false, lexicalGlosses: false, semanticReferents: false,
      localPurposeIsNotWholeBookTelos: true, releaseStatus: "NOT_RELEASED" }
  };
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(packet, null, 2) + "\n");
  console.log(JSON.stringify({ output, datasetCommit: commit, verses: verses.length, tokens: tokens.length,
    finiteClauses: Object.keys(advisory.clauses).length, releaseStatus: "NOT_RELEASED" }));
} finally {
  await server.close();
}
