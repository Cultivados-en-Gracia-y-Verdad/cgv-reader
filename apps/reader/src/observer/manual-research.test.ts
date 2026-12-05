import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptComparison, comparisonIsAccepted, emptyResearchStore, parseResearchStore,
  researchReviewProblems, buildResearchHandoff, rawResearchHash, writeResearchIfUnchanged, readResearchForms, mergeResearchForm, type ComparisonProposal } from "./manual-research.ts";

const context = { bookId: "1juan", datasetId: "synthetic-fixture", datasetVersion: "1" };
function comparison(): ComparisonProposal {
  return { id: "fixture-comparison", source: { bookId: "1juan", bibleVersion: "LBF", verses: [{ chapter: 1, verse: 9, text: "SYNTHETIC SOURCE FIXTURE" }] },
    target: { bookId: "salmos", bibleVersion: "RV1909", verses: [{ chapter: 32, verse: 5, text: "SYNTHETIC COMPARISON FIXTURE" }] },
    question: "Which actions are attributed to each participant?", similarities: "Acknowledgment and forgiveness.",
    differences: "Different literary settings.", limits: "The comparison does not establish an identical chronology.",
    proposedBy: "Fixture learner", updatedAt: "2026-12-05T12:00:00Z" };
}

test("a reference alone cannot become accepted evidence", async () => {
  const item = comparison();
  item.limits = "";
  await assert.rejects(acceptComparison(item, context, "Human", true), /limits/);
  await assert.rejects(acceptComparison(comparison(), context, "Human", false), /Explicit/);
});

test("human acceptance binds both passages, reasoning and dataset", async () => {
  const item = await acceptComparison(comparison(), context, "Human", true);
  assert.equal(await comparisonIsAccepted(item, context), true);
  assert.equal(await comparisonIsAccepted({ ...item, similarities: "Changed reasoning" }, context), false);
  assert.equal(await comparisonIsAccepted(item, { ...context, datasetVersion: "2" }), false);
  const changed = structuredClone(item);
  changed.target.verses[0].text = "Changed comparison text";
  assert.equal(await comparisonIsAccepted(changed, context), false);
});

test("unaccepted comparison cannot support an explanation", async () => {
  const store = emptyResearchStore(context);
  store.comparisons.push(comparison());
  store.explanations.push({ id: "explanation", source: comparison().source, observation: "Observed fixture.",
    explanation: "Fuller fixture explanation.", limits: "Explicit fixture limits.", author: "Author", updatedAt: "2026-12-05", comparisonIds: ["fixture-comparison"] });
  assert.ok((await researchReviewProblems(store, context)).some(problem => /unaccepted/.test(problem)));
  store.comparisons[0] = await acceptComparison(store.comparisons[0], context, "Human", true);
  assert.deepEqual(await researchReviewProblems(store, context), []);
});

test("old dataset and foreign book research are never silently migrated into current evidence", () => {
  const store = emptyResearchStore(context);
  assert.equal(parseResearchStore(JSON.stringify(store), { ...context, datasetVersion: "2" }).context.datasetVersion, "1");
  assert.throws(() => parseResearchStore(JSON.stringify(store), { ...context, bookId: "romanos" }), /another book/);
});

test("a stale handoff cannot claim the current dataset; the export includes the exact draft", async () => {
  const store = emptyResearchStore(context);
  await assert.rejects(buildResearchHandoff(store, { ...context, datasetVersion: "2" }, "draft"), /older dataset/);
  const handoff = await buildResearchHandoff(store, context, "EXACT SYNTHETIC DRAFT\n") as Record<string, unknown>;
  assert.equal(handoff.markdown, "EXACT SYNTHETIC DRAFT\n");
  assert.equal(handoff.markdownSha256, await rawResearchHash(handoff.markdown as string));
  assert.ok(handoff.id && handoff.exportedAt);
  assert.equal(handoff.reviewRequired, true);
});

test("a stale browser writer cannot overwrite another window's research", () => {
  let raw: string | null = null;
  const storage = { getItem: () => raw, setItem: (_key: string, value: string) => { raw = value; } };
  const first = emptyResearchStore(context);
  first.comparisons.push(comparison());
  writeResearchIfUnchanged(storage, "fixture", null, first);
  assert.throws(() => writeResearchIfUnchanged(storage, "fixture", null, emptyResearchStore(context)), /another window/);
  assert.equal(JSON.parse(raw!).comparisons.length, 1);
});

test("withdrawal invalidates use without erasing the prior human decision", async () => {
  const accepted = await acceptComparison(comparison(), context, "Human", true);
  const withdrawn = { ...accepted, withdrawn: { by: "Human", at: "2026-12-05", reason: "Not relevant to the claim." } };
  assert.equal(await comparisonIsAccepted(withdrawn, context), false);
  await assert.rejects(acceptComparison(withdrawn, context, "Human", true), /withdrawn/);
  assert.deepEqual(withdrawn.accepted, accepted.accepted);
});

test("unfinished forms survive reload and preserve separate windows and dataset identities", () => {
  const one = mergeResearchForm(null, "window-one", { context, updatedAt: "2026-12-05T12:00:00Z", fields: { explanation: "First draft" } });
  const two = mergeResearchForm(JSON.stringify(one), "window-two", { context: { ...context, datasetVersion: "2" }, updatedAt: "2026-12-05T13:00:00Z", fields: { explanation: "Second draft" } });
  const restored = readResearchForms(JSON.stringify(two), context.bookId);
  assert.equal(restored.drafts["window-one"].fields.explanation, "First draft");
  assert.equal(restored.drafts["window-one"].context.datasetVersion, "1");
  assert.equal(restored.drafts["window-two"].fields.explanation, "Second draft");
  assert.throws(() => readResearchForms(JSON.stringify(two), "romanos"), /Unsupported/);
});
